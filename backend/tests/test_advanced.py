"""Tests for all 12 advanced StayWise features."""

from __future__ import annotations

import io
import json
import sys
from pathlib import Path

import pandas as pd
import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.main import app, load_artifacts


@pytest.fixture(scope="module")
def client():
    load_artifacts()
    with TestClient(app) as c:
        yield c


def _high_risk_profile(**overrides):
    row = {
        "customerID": "DEMO-HIGH-01",
        "gender": "Female",
        "SeniorCitizen": "Yes",
        "Partner": "No",
        "Dependents": "No",
        "tenure": 2,
        "PhoneService": "Yes",
        "MultipleLines": "Yes",
        "InternetService": "Fiber optic",
        "OnlineSecurity": "No",
        "OnlineBackup": "No",
        "DeviceProtection": "No",
        "TechSupport": "No",
        "StreamingTV": "Yes",
        "StreamingMovies": "Yes",
        "Contract": "Month-to-month",
        "PaperlessBilling": "Yes",
        "PaymentMethod": "Electronic check",
        "MonthlyCharges": 102.45,
        "TotalCharges": 204.9,
    }
    row.update(overrides)
    return row


def test_feature_5_7_8_predict_enrichment(client: TestClient):
    prof = _high_risk_profile()
    res = client.post("/api/predict", json=prof)
    assert res.status_code == 200
    body = res.json()

    # #5 Similar-Customer Evidence
    sim = body["similar_customers"]
    assert sim is not None
    assert sim["k"] == 5
    assert 0.0 <= sim["churn_share_pct"] <= 100.0
    assert all(n["customerID"] != prof["customerID"] for n in sim["neighbors"])

    # #7 Score Confidence Range (100 bootstrap models)
    conf = body["confidence_range"]
    assert conf is not None
    assert conf["n_models"] == 100
    assert conf["low_pct"] <= conf["high_pct"]
    assert isinstance(conf["is_borderline"], bool)

    # #8 Unfamiliar Customer Warning (normal profile vs extreme profile)
    ood = body["unfamiliar_warning"]
    assert ood is not None
    assert "distance_limit_p95" in ood

    extreme = _high_risk_profile(MonthlyCharges=450.0, TotalCharges=48000.0, Contract="MysteryPlan")
    r_ext = client.post("/api/predict", json=extreme)
    assert r_ext.status_code == 200
    ood_ext = r_ext.json()["unfamiliar_warning"]
    assert ood_ext["is_unfamiliar"] is True
    assert ood_ext["severity"] == "high"
    assert len(ood_ext["reasons"]) >= 2


def test_feature_2_smallest_change_finder(client: TestClient):
    res = client.post("/api/smallest-change", json={"profile": _high_risk_profile(), "max_changes": 3})
    assert res.status_code == 200
    body = res.json()
    assert "immutable_fields" in body
    assert "gender" in body["immutable_fields"]
    assert "tenure" in body["immutable_fields"]
    if body["found"]:
        assert 1 <= len(body["changes"]) <= 3
        for ch in body["changes"]:
            assert ch["feature"] not in body["immutable_fields"]

    # Already Low risk profile
    low_prof = _high_risk_profile(
        tenure=64,
        Contract="Two year",
        InternetService="DSL",
        OnlineSecurity="Yes",
        TechSupport="Yes",
        PaymentMethod="Credit card (automatic)",
        MonthlyCharges=55.0,
        TotalCharges=3520.0,
    )
    r_low = client.post("/api/smallest-change", json={"profile": low_prof})
    assert r_low.status_code == 200
    assert r_low.json()["already_low"] is True


def test_feature_1_budget_optimizer(client: TestClient):
    res = client.post(
        "/api/budget-optimize",
        json={"budget": 500, "offer_cost": 25, "success_rate": 0.30, "months_kept": 6, "min_risk_level": "High"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["total_spend"] <= 500.0
    assert body["selected_count"] <= 20
    assert body["remaining_budget"] >= 0.0
    assert all(c["expected_net_gain"] > 0 for c in body["selected_customers"])


def test_feature_3_campaign_test_lab(client: TestClient):
    split_res = client.post("/api/campaign/split", json={"sample_size": 100, "seed": 42, "risk_filter": "High"})
    assert split_res.status_code == 200
    sb = split_res.json()
    assert sb["total_assigned"] == 100
    assert sb["offer_count"] == 50
    assert sb["control_count"] == 50
    assert sb["risk_balance_diff_pts"] < 5.0

    # Synthetic demo endpoint
    demo_res = client.get("/api/campaign/demo")
    assert demo_res.status_code == 200
    db = demo_res.json()
    assert db["is_synthetic_demo"] is True
    assert 0.0 <= db["p_value"] <= 1.0

    # Analyze uploaded small sample CSV -> triggers small_sample_warning
    small_csv = "group,outcome_churned\n" + "offer,No\n" * 10 + "offer,Yes\n" * 2 + "control,Yes\n" * 8 + "control,No\n" * 4
    up_res = client.post("/api/campaign/analyze", files={"file": ("exp.csv", small_csv.encode(), "text/csv")})
    assert up_res.status_code == 200
    ub = up_res.json()
    assert ub["small_sample_warning"] is True
    assert ub["is_synthetic_demo"] is False

    # Missing required columns rejected
    bad_csv = "a,b\n1,2\n"
    bad_res = client.post("/api/campaign/analyze", files={"file": ("bad.csv", bad_csv.encode(), "text/csv")})
    assert bad_res.status_code == 400


def test_feature_4_reason_based_clusters(client: TestClient):
    res = client.post("/api/clusters", json={"min_risk_level": "High"})
    assert res.status_code == 200
    body = res.json()
    assert 2 <= body["best_k"] <= 6
    assert len(body["groups"]) == body["best_k"]
    assert all(g["size"] > 0 and g["suggested_action"] for g in body["groups"])


def test_feature_6_survival_curves(client: TestClient):
    res = client.get("/api/survival")
    assert res.status_code == 200
    body = res.json()
    assert len(body["by_contract"]["summary"]) == 3
    assert len(body["by_payment_method"]["summary"]) == 4
    assert "snapshot" in body["limitation"].lower()


def test_feature_9_data_drift_monitor(client: TestClient):
    res = client.post("/api/drift", json={})
    assert res.status_code == 200
    body = res.json()
    assert body["insufficient_rows"] is False
    assert len(body["columns"]) > 0
    assert body["overall_status"] in {"stable", "watch", "changed"}

    # Small sample warns about min row count
    tiny = [_high_risk_profile(customerID=f"T-{i}") for i in range(10)]
    r_tiny = client.post("/api/drift", json={"rows": tiny})
    assert r_tiny.status_code == 200
    assert r_tiny.json()["insufficient_rows"] is True


def test_feature_10_fairness_check(client: TestClient):
    res = client.get("/api/fairness")
    assert res.status_code == 200
    body = res.json()
    assert "gender" in body["audits"]
    assert "SeniorCitizen" in body["audits"]
    assert "do not prove a model is 'fair'" in body["note"].lower()
    for audit in body["audits"].values():
        assert all(g["size"] > 0 for g in audit["groups"])


def test_feature_11_portfolio_scenario_lab(client: TestClient):
    res = client.post(
        "/api/scenario",
        json={
            "filter_contract": "Month-to-month",
            "change_feature": "Contract",
            "change_value": "One year",
            "adoption_rate": 0.4,
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["is_simulation"] is True
    assert body["matched_customers"] > 0
    assert body["after"]["avg_risk_pct"] <= body["before"]["avg_risk_pct"]

    # Reject immutable column
    r_bad = client.post(
        "/api/scenario",
        json={"change_feature": "gender", "change_value": "Female", "adoption_rate": 0.5},
    )
    assert r_bad.status_code == 400


def test_feature_12_smart_column_mapper(client: TestClient):
    messy = _high_risk_profile()
    renamed = {
        "cust_id": messy["customerID"],
        "sex": messy["gender"],
        "senior": 1,
        "married": messy["Partner"],
        "has_dependents": messy["Dependents"],
        "months_active": messy["tenure"],
        "phone": messy["PhoneService"],
        "multi_line": messy["MultipleLines"],
        "internet_type": messy["InternetService"],
        "security": messy["OnlineSecurity"],
        "backup": messy["OnlineBackup"],
        "protection": messy["DeviceProtection"],
        "support": messy["TechSupport"],
        "tv": messy["StreamingTV"],
        "movies": messy["StreamingMovies"],
        "plan_term": "Monthly",
        "ebill": messy["PaperlessBilling"],
        "pay_method": messy["PaymentMethod"],
        "monthly_bill": messy["MonthlyCharges"],
        "total_billed": messy["TotalCharges"],
    }
    buf = io.StringIO()
    pd.DataFrame([renamed]).to_csv(buf, index=False)
    csv_bytes = buf.getvalue().encode("utf-8")

    sug_res = client.post("/api/mapper/suggest", files={"file": ("messy.csv", csv_bytes, "text/csv")})
    assert sug_res.status_code == 200
    sb = sug_res.json()
    assert sb["suggested_column_map"]["Contract"] == "plan_term"
    assert sb["suggested_column_map"]["MonthlyCharges"] == "monthly_bill"

    # Reject duplicate mapping
    dup_map = dict(sb["suggested_column_map"])
    dup_map["Partner"] = "sex"
    r_dup = client.post(
        "/api/mapper/apply",
        files={"file": ("messy.csv", csv_bytes, "text/csv")},
        data={"column_map_json": json.dumps({k: v for k, v in dup_map.items() if v})},
    )
    assert r_dup.status_code == 400

    # Reject missing required mapping
    miss_map = {k: v for k, v in sb["suggested_column_map"].items() if v and k != "Contract"}
    r_miss = client.post(
        "/api/mapper/apply",
        files={"file": ("messy.csv", csv_bytes, "text/csv")},
        data={"column_map_json": json.dumps(miss_map)},
    )
    assert r_miss.status_code == 400

    # Apply valid mapping + value map
    ok_map = {k: v for k, v in sb["suggested_column_map"].items() if v}
    val_map = {"Contract": {"Monthly": "Month-to-month"}}
    r_ok = client.post(
        "/api/mapper/apply",
        files={"file": ("messy.csv", csv_bytes, "text/csv")},
        data={
            "column_map_json": json.dumps(ok_map),
            "value_map_json": json.dumps(val_map),
        },
    )
    assert r_ok.status_code == 200
    assert len(r_ok.json()["rows"]) == 1
