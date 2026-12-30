"""Comprehensive backend tests for StayWise: cleaning, pipeline, SHAP, and API."""

from __future__ import annotations

import io
import sys
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app import config
from app.data import (
    DataValidationError,
    clean_telco_dataframe,
    parse_csv_bytes,
    validate_customer_combinations,
)
from app.main import app, load_artifacts


@pytest.fixture(scope="module")
def client():
    load_artifacts()
    with TestClient(app) as c:
        yield c


def _base_customer(**overrides):
    row = {
        "customerID": "TEST-001",
        "gender": "Female",
        "SeniorCitizen": "No",
        "Partner": "Yes",
        "Dependents": "No",
        "tenure": 12,
        "PhoneService": "Yes",
        "MultipleLines": "No",
        "InternetService": "DSL",
        "OnlineSecurity": "Yes",
        "OnlineBackup": "No",
        "DeviceProtection": "No",
        "TechSupport": "Yes",
        "StreamingTV": "No",
        "StreamingMovies": "No",
        "Contract": "One year",
        "PaperlessBilling": "No",
        "PaymentMethod": "Credit card (automatic)",
        "MonthlyCharges": 55.0,
        "TotalCharges": 660.0,
    }
    row.update(overrides)
    return row


def _make_csv(rows: list[dict]) -> bytes:
    buf = io.StringIO()
    pd.DataFrame(rows).to_csv(buf, index=False)
    return buf.getvalue().encode("utf-8")


# --- 1. Business logic tests ---
def test_risk_level_thresholds():
    assert config.get_risk_level(0.0) == "Low"
    assert config.get_risk_level(0.2999) == "Low"
    assert config.get_risk_level(0.30) == "Medium"
    assert config.get_risk_level(0.5999) == "Medium"
    assert config.get_risk_level(0.60) == "High"
    assert config.get_risk_level(0.99) == "High"


# --- 2. Data cleaning tests ---
def test_clean_blank_total_charges_and_duplicates():
    r1 = _base_customer(customerID="A1", tenure=0, TotalCharges=" ", Churn="No")
    r2 = _base_customer(customerID="A2", tenure=5, TotalCharges="250.5", Churn="Yes")
    r3 = dict(r2)  # duplicate row
    raw = pd.DataFrame([r1, r2, r3])
    cleaned, y, report = clean_telco_dataframe(raw, require_target=True)

    assert len(cleaned) == 2
    assert report["duplicate_rows"] == 1
    assert report["blank_total_charges_fixed"] == 1
    assert cleaned.loc[cleaned["customerID"] == "A1", "TotalCharges"].iloc[0] == 0.0
    assert list(y.astype(int)) == [0, 1]


def test_clean_excludes_leakage_columns_and_flags_unknowns():
    r = _base_customer(
        Contract="Three year VIP",
        ChurnScore="99",
        ChurnReason="Price",
        ExtraNote="hello",
    )
    cleaned, y, report = clean_telco_dataframe(pd.DataFrame([r]), require_target=False)

    assert len(cleaned) == 1
    assert y is None
    assert "ChurnScore" in report["leakage_columns_excluded"]
    assert "ChurnReason" in report["leakage_columns_excluded"]
    assert "ExtraNote" in report["extra_columns"]
    assert "Contract" in report["unknown_categories_by_column"]
    assert "Three year VIP" in report["unknown_categories_by_column"]["Contract"]


def test_clean_skips_negative_and_wrong_type_rows():
    good = _base_customer(customerID="GOOD")
    bad_neg = _base_customer(customerID="NEG", MonthlyCharges=-15.0)
    bad_str = _base_customer(customerID="STR", tenure="abc")
    cleaned, _y, report = clean_telco_dataframe(pd.DataFrame([good, bad_neg, bad_str]))

    assert len(cleaned) == 1
    assert cleaned.iloc[0]["customerID"] == "GOOD"
    assert report["skipped_rows"] == 2
    assert len(report["row_errors"]) == 2


def test_clean_missing_required_column_raises():
    df = pd.DataFrame([{"customerID": "X", "tenure": 10}])
    with pytest.raises(DataValidationError) as exc:
        clean_telco_dataframe(df)
    assert "Missing required column" in exc.value.message


def test_parse_empty_and_oversized_csv():
    with pytest.raises(DataValidationError):
        parse_csv_bytes(b"")
    with pytest.raises(DataValidationError):
        parse_csv_bytes(b"   \n  ")
    oversized = b"a" * (config.MAX_UPLOAD_BYTES + 10)
    with pytest.raises(DataValidationError):
        parse_csv_bytes(oversized)


def test_impossible_service_combinations():
    bad_net = _base_customer(InternetService="No", OnlineSecurity="Yes")
    errs = validate_customer_combinations(bad_net)
    assert len(errs) >= 1
    assert "internet service is 'No'" in errs[0]

    bad_phone = _base_customer(PhoneService="No", MultipleLines="Yes")
    errs2 = validate_customer_combinations(bad_phone)
    assert len(errs2) >= 1
    assert "phone service is 'No'" in errs2[0]


# --- 3. Pipeline & SHAP tests ---
def test_pipeline_handles_unknown_categories_and_shap_additivity():
    assert config.MODEL_PATH.exists(), "Run train.py before running tests"
    assert config.EXPLAINER_PATH.exists(), "Run train.py before running tests"

    pipeline = joblib.load(config.MODEL_PATH)
    explainer = joblib.load(config.EXPLAINER_PATH)

    # Confirm customerID and Churn are not used by the pipeline
    test_row = _base_customer(Contract="UnknownPromoPlan", PaymentMethod="Crypto")
    df_one = pd.DataFrame([test_row])[config.FEATURE_COLUMNS]
    proba = float(pipeline.predict_proba(df_one)[0, 1])
    assert 0.0 <= proba <= 1.0

    # Confirm SHAP additivity (base value + sum of grouped SHAP == model log-odds)
    explanation = explainer.explain_customer(df_one)
    check = explanation["log_odds_check"]
    assert check["verified"] is True
    assert check["abs_error"] < 1e-4

    # Verify grouped features contain original names, not one-hot names
    factor_names = {f["feature"] for f in explanation["factors"]}
    assert factor_names == set(config.FEATURE_COLUMNS)


def test_class_weighting_is_none():
    pipeline = joblib.load(config.MODEL_PATH)
    clf = pipeline.named_steps["classifier"]
    assert clf.class_weight is None


# --- 4. API Endpoint tests ---
def test_health_and_schema(client: TestClient):
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["model_loaded"] is True
    assert body["dataset_loaded"] is True

    schema_res = client.get("/api/schema")
    assert schema_res.status_code == 200
    schema = schema_res.json()
    assert schema["limits"]["max_upload_mb"] == 5
    assert schema["limits"]["max_rows"] == 10000
    assert len(schema["sample_profiles"]) == 3

    # Confirm the 3 sample profiles actually score Low, Medium, High
    expected_map = {p["id"]: p["expected_risk"] for p in schema["sample_profiles"]}
    assert expected_map == {"low": "Low", "medium": "Medium", "high": "High"}
    for prof in schema["sample_profiles"]:
        pred = client.post("/api/predict", json=prof["profile"])
        assert pred.status_code == 200
        assert pred.json()["risk_level"] == prof["expected_risk"], (
            f"Profile {prof['id']} scored {pred.json()['risk_level']} ({pred.json()['probability_pct']}%)"
        )


def test_summary_sample_template_and_model(client: TestClient):
    sum_res = client.get("/api/summary")
    assert sum_res.status_code == 200
    summary = sum_res.json()
    assert summary["total_customers"] > 7000
    assert summary["has_dates"] is False
    assert len(summary["insights"]) >= 3

    samp_res = client.get("/api/sample?limit=5")
    assert samp_res.status_code == 200
    assert len(samp_res.json()["rows"]) == 5

    tpl_res = client.get("/api/sample/template")
    assert tpl_res.status_code == 200
    assert "text/csv" in tpl_res.headers["content-type"]
    assert "customerID" in tpl_res.text

    mod_res = client.get("/api/model")
    assert mod_res.status_code == 200
    model_info = mod_res.json()
    assert model_info["test_metrics"]["roc_auc"] > 0.75
    assert model_info["shap_verification"]["verified"] is True
    assert len(model_info["global_importance"]) == len(config.FEATURE_COLUMNS)

    # Alias /api/metrics matches
    metrics_res = client.get("/api/metrics")
    assert metrics_res.status_code == 200
    assert metrics_res.json()["best_C"] == model_info["best_C"]


def test_predict_and_explain_validation(client: TestClient):
    valid = _base_customer()
    res = client.post("/api/predict", json=valid)
    assert res.status_code == 200
    data = res.json()
    assert data["log_odds_check"]["verified"] is True
    assert len(data["suggestions"]) >= 1
    assert "not proven causes" in data["pattern_disclaimer"]

    res_explain = client.post("/api/explain", json=valid)
    assert res_explain.status_code == 200
    assert res_explain.json()["probability"] == data["probability"]

    # Impossible combination rejected
    bad_combo = _base_customer(InternetService="No", TechSupport="Yes")
    r422 = client.post("/api/predict", json=bad_combo)
    assert r422.status_code == 422

    # Negative charge rejected by Pydantic
    bad_num = _base_customer(MonthlyCharges=-10)
    r_neg = client.post("/api/predict", json=bad_num)
    assert r_neg.status_code == 422

    # Unknown category handled safely
    unk = _base_customer(Contract="Custom Enterprise")
    r_unk = client.post("/api/predict", json=unk)
    assert r_unk.status_code == 200
    assert len(r_unk.json()["unknown_categories"]) == 1


def test_score_batch_valid_without_churn_and_error_cases(client: TestClient):
    # Valid CSV without Churn column
    csv_no_churn = _make_csv([
        _base_customer(customerID="U1", tenure=0, TotalCharges=" "),
        _base_customer(customerID="U2", Contract="Month-to-month", tenure=2, MonthlyCharges=95.0, TotalCharges=190.0),
    ])
    res = client.post("/api/score-batch", files={"file": ("customers.csv", csv_no_churn, "text/csv")})
    assert res.status_code == 200
    body = res.json()
    assert body["quality"]["has_churn_column"] is False
    assert body["summary"]["has_actual_churn"] is False
    assert body["summary"]["actual_churn_rate"] is None
    assert body["quality"]["blank_total_charges_fixed"] == 1
    assert len(body["rows"]) == 2

    # Valid CSV with Churn, extra col, unknown category, and one bad row
    csv_mixed = _make_csv([
        _base_customer(customerID="M1", Churn="Yes", Contract="MysteryPlan", ExtraCol="abc"),
        _base_customer(customerID="M2", Churn="No", MonthlyCharges="not-a-number"),
    ])
    res2 = client.post("/api/score-batch", files={"file": ("mixed.csv", csv_mixed, "text/csv")})
    assert res2.status_code == 200
    b2 = res2.json()
    assert b2["quality"]["has_churn_column"] is True
    assert b2["quality"]["valid_rows_scored"] == 1
    assert b2["quality"]["skipped_rows"] == 1
    assert "Contract" in b2["quality"]["unknown_categories_by_column"]
    assert "ExtraCol" in b2["quality"]["extra_columns"]

    # Empty file
    res_empty = client.post("/api/score-batch", files={"file": ("empty.csv", b"", "text/csv")})
    assert res_empty.status_code == 400

    # Missing column
    res_miss = client.post(
        "/api/score-batch",
        files={"file": ("missing.csv", b"customerID,tenure\n1,12\n", "text/csv")},
    )
    assert res_miss.status_code == 400

    # Non-CSV file
    res_txt = client.post("/api/score-batch", files={"file": ("bad.txt", b"hello", "text/plain")})
    assert res_txt.status_code == 400

    # Oversized > 5 MB file
    big = b"x" * (config.MAX_UPLOAD_BYTES + 1024)
    res_big = client.post("/api/score-batch", files={"file": ("big.csv", big, "text/csv")})
    assert res_big.status_code == 413
