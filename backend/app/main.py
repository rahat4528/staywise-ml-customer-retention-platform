"""FastAPI backend for StayWise — explainable customer churn analytics platform + 12 standout features."""

from __future__ import annotations

import csv
import io
import json
from contextlib import asynccontextmanager
from typing import Any

import joblib
import pandas as pd
from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

from . import config
from .data import (
    DataValidationError,
    clean_telco_dataframe,
    compute_dataset_summary,
    load_sample_dataset,
    parse_csv_bytes,
    validate_customer_combinations,
)
from .features_core import (
    DEFAULT_PRICE_DELTAS,
    check_unfamiliar_customer,
    compute_confidence_range,
    find_similar_customers,
    find_smallest_change,
)
from .features_monitoring import (
    apply_column_and_value_mapping,
    compute_data_drift,
    suggest_column_mapping,
)
from .features_portfolio import (
    analyze_campaign_outcomes,
    compute_reason_based_clusters,
    create_balanced_campaign_split,
    make_synthetic_campaign_demo,
    optimize_retention_budget,
    run_portfolio_scenario,
)
from .schemas import BatchScoreResponse, CustomerInput, HealthResponse


class AppState:
    pipeline: Any = None
    explainer: Any = None
    bootstrap: dict[str, Any] | None = None
    neighbors: dict[str, Any] | None = None
    metrics: dict[str, Any] = {}
    data_report: dict[str, Any] = {}
    sample_profiles: list[dict[str, Any]] = []
    survival: dict[str, Any] = {}
    fairness: dict[str, Any] = {}
    drift_baseline: dict[str, Any] = {}
    sample_df: pd.DataFrame | None = None
    sample_scored_df: pd.DataFrame | None = None
    sample_summary: dict[str, Any] | None = None
    sample_quality: dict[str, Any] | None = None
    is_synthetic: bool = config.IS_SYNTHETIC_DEFAULT
    classification_threshold: float = 0.50


state = AppState()


def _score_dataframe(df: pd.DataFrame) -> pd.DataFrame:
    if state.pipeline is None:
        raise HTTPException(status_code=503, detail="Model is not loaded yet.")
    probs = state.pipeline.predict_proba(df[config.FEATURE_COLUMNS])[:, 1]
    out = df.copy()
    out["probability"] = [round(float(p), 4) for p in probs]
    out["probability_pct"] = [round(float(p) * 100, 1) for p in probs]
    out["risk_level"] = [config.get_risk_level(float(p)) for p in probs]
    out["predicted_churn"] = [bool(p >= state.classification_threshold) for p in probs]
    monthly = out["MonthlyCharges"].fillna(0.0).to_numpy(dtype=float)
    out["revenue_at_risk"] = [round(float(p * m), 2) for p, m in zip(probs, monthly)]
    return out


def _df_to_scored_rows(scored_df: pd.DataFrame) -> list[dict[str, Any]]:
    cols = [
        config.ID_COL,
        *config.FEATURE_COLUMNS,
        "probability",
        "probability_pct",
        "risk_level",
        "predicted_churn",
        "revenue_at_risk",
    ]
    has_churn = config.TARGET_COL in scored_df.columns
    if has_churn:
        cols.append(config.TARGET_COL)

    records: list[dict[str, Any]] = []
    for row in scored_df[cols].to_dict(orient="records"):
        cleaned_row: dict[str, Any] = {}
        for k, v in row.items():
            if pd.isna(v):
                cleaned_row[k] = None if k == config.TARGET_COL else (0.0 if k in config.NUMERIC_FEATURES else "Unknown")
            elif k in config.NUMERIC_FEATURES or k in {"probability", "probability_pct", "revenue_at_risk"}:
                cleaned_row[k] = float(v)
            elif k == "predicted_churn":
                cleaned_row[k] = bool(v)
            else:
                cleaned_row[k] = str(v)
        if not has_churn:
            cleaned_row[config.TARGET_COL] = None
        records.append(cleaned_row)
    return records


def _resolve_active_scored_df(rows: list[dict[str, Any]] | None) -> pd.DataFrame:
    """Use caller-supplied uploaded rows (if present) or fall back to sample scored dataset."""
    if rows is None or len(rows) == 0:
        if state.sample_scored_df is None:
            raise HTTPException(status_code=503, detail="Sample dataset is not loaded.")
        return state.sample_scored_df
    if len(rows) > config.MAX_ROWS:
        raise HTTPException(status_code=400, detail=f"Too many rows (max {config.MAX_ROWS:,}).")
    raw_df = pd.DataFrame(rows)
    cleaned_df, _y, _rep = clean_telco_dataframe(raw_df, require_target=False)
    return _score_dataframe(cleaned_df)


def load_artifacts() -> None:
    if config.MODEL_PATH.exists():
        state.pipeline = joblib.load(config.MODEL_PATH)
    if config.EXPLAINER_PATH.exists():
        state.explainer = joblib.load(config.EXPLAINER_PATH)
    if config.ADVANCED_PATH.exists():
        adv = joblib.load(config.ADVANCED_PATH)
        state.bootstrap = adv.get("bootstrap")
        state.neighbors = adv.get("neighbors")
    if config.METRICS_PATH.exists():
        state.metrics = json.loads(config.METRICS_PATH.read_text(encoding="utf-8"))
        state.classification_threshold = float(state.metrics.get("selected_threshold", 0.50))
    if config.DATA_REPORT_PATH.exists():
        state.data_report = json.loads(config.DATA_REPORT_PATH.read_text(encoding="utf-8"))
    if config.SAMPLE_PROFILES_PATH.exists():
        state.sample_profiles = json.loads(config.SAMPLE_PROFILES_PATH.read_text(encoding="utf-8"))
    if config.SURVIVAL_PATH.exists():
        state.survival = json.loads(config.SURVIVAL_PATH.read_text(encoding="utf-8"))
    if config.FAIRNESS_PATH.exists():
        state.fairness = json.loads(config.FAIRNESS_PATH.read_text(encoding="utf-8"))
    if config.DRIFT_BASELINE_PATH.exists():
        state.drift_baseline = json.loads(config.DRIFT_BASELINE_PATH.read_text(encoding="utf-8"))

    if config.DATASET_PATH.exists() and state.pipeline is not None:
        cleaned_df, _y, report, is_synth = load_sample_dataset()
        state.is_synthetic = is_synth
        state.sample_df = cleaned_df
        state.sample_scored_df = _score_dataframe(cleaned_df)
        state.sample_summary = compute_dataset_summary(
            state.sample_scored_df,
            classification_threshold=state.classification_threshold,
            is_synthetic=is_synth,
            source_name=config.DATASET_SOURCE_NAME,
        )
        state.sample_quality = {k: v for k, v in report.items() if k != "row_errors"}


@asynccontextmanager
async def lifespan(_app: FastAPI):
    load_artifacts()
    yield


app = FastAPI(
    title=config.APP_NAME,
    version=config.APP_VERSION,
    description="Explainable customer churn prediction & retention planning API powered by Logistic Regression and SHAP.",
    lifespan=lifespan,
)

app.add_middleware(GZipMiddleware, minimum_size=1024)
app.add_middleware(
    CORSMiddleware,
    allow_origins=config.get_allowed_origins(),
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


@app.exception_handler(DataValidationError)
async def handle_data_validation_error(_request, exc: DataValidationError):
    return JSONResponse(status_code=400, content={"detail": exc.message, "details": exc.details})


@app.exception_handler(ValueError)
async def handle_value_error(_request, exc: ValueError):
    return JSONResponse(status_code=400, content={"detail": str(exc)})


async def _read_upload_bytes(file: UploadFile) -> bytes:
    filename = (file.filename or "upload.csv").strip()
    if filename and not filename.lower().endswith(".csv"):
        raise DataValidationError("Please upload a .csv file.")
    chunks: list[bytes] = []
    total_size = 0
    while True:
        chunk = await file.read(1024 * 1024)
        if not chunk:
            break
        total_size += len(chunk)
        if total_size > config.MAX_UPLOAD_BYTES:
            mb = config.MAX_UPLOAD_BYTES // (1024 * 1024)
            raise HTTPException(
                status_code=413,
                detail=f"File is too large (over {mb} MB limit). Please upload a smaller CSV.",
            )
        chunks.append(chunk)
    return b"".join(chunks)


# --- Core Endpoints ---
@app.get("/health", response_model=HealthResponse)
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "app_name": config.APP_NAME,
        "version": config.APP_VERSION,
        "model_loaded": state.pipeline is not None and state.explainer is not None,
        "dataset_loaded": state.sample_scored_df is not None,
        "is_synthetic": state.is_synthetic,
        "source_name": config.DATASET_SOURCE_NAME,
        "classification_threshold": state.classification_threshold if state.pipeline is not None else None,
    }


@app.get("/api/schema")
def get_schema() -> dict[str, Any]:
    return {
        "app_name": "StayWise",
        "version": config.APP_VERSION,
        "dataset": {
            "source_name": config.DATASET_SOURCE_NAME,
            "source_url": config.DATASET_SOURCE_URL,
            "is_synthetic": state.is_synthetic,
            "has_dates": False,
        },
        "limits": {
            "max_upload_bytes": config.MAX_UPLOAD_BYTES,
            "max_upload_mb": config.MAX_UPLOAD_BYTES // (1024 * 1024),
            "max_rows": config.MAX_ROWS,
        },
        "id_column": config.ID_COL,
        "target_column": config.TARGET_COL,
        "numeric_features": config.NUMERIC_FEATURES,
        "categorical_features": config.CATEGORICAL_FEATURES,
        "feature_columns": config.FEATURE_COLUMNS,
        "expected_upload_columns": config.EXPECTED_UPLOAD_COLUMNS,
        "feature_labels": config.FEATURE_LABELS,
        "feature_groups": config.FEATURE_GROUPS,
        "allowed_categories": config.ALLOWED_CATEGORIES,
        "numeric_constraints": config.NUMERIC_CONSTRAINTS,
        "internet_addon_columns": config.INTERNET_ADDON_COLUMNS,
        "risk_bands": config.RISK_BANDS,
        "classification_threshold": state.classification_threshold,
        "sample_profiles": state.sample_profiles,
        "default_price_deltas": DEFAULT_PRICE_DELTAS,
    }


@app.get("/api/summary")
def get_summary() -> dict[str, Any]:
    if state.sample_summary is None:
        raise HTTPException(status_code=503, detail="Sample dataset summary is not available.")
    return state.sample_summary


@app.get("/api/sample")
def get_sample(limit: int | None = Query(default=None, ge=1, le=config.MAX_ROWS)) -> dict[str, Any]:
    if state.sample_scored_df is None or state.sample_summary is None or state.sample_quality is None:
        raise HTTPException(status_code=503, detail="Sample dataset is not loaded.")
    df_out = state.sample_scored_df.head(limit) if limit is not None else state.sample_scored_df
    return {
        "rows": _df_to_scored_rows(df_out),
        "summary": state.sample_summary,
        "quality": state.sample_quality,
        "errors": [],
    }


@app.get("/api/sample/template")
def download_template() -> StreamingResponse:
    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, fieldnames=config.EXPECTED_UPLOAD_COLUMNS + [config.TARGET_COL])
    writer.writeheader()
    for idx, prof in enumerate(state.sample_profiles):
        row = {col: prof["profile"].get(col, "") for col in config.EXPECTED_UPLOAD_COLUMNS}
        row[config.TARGET_COL] = "Yes" if idx == 2 else "No"
        writer.writerow(row)
    buffer.seek(0)
    return StreamingResponse(
        iter([buffer.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="staywise-template.csv"'},
    )


@app.get("/api/model")
@app.get("/api/metrics")
def get_model() -> dict[str, Any]:
    if not state.metrics:
        raise HTTPException(status_code=503, detail="Model metrics are not available.")
    return {
        **state.metrics,
        "risk_bands": config.RISK_BANDS,
        "data_report": state.data_report,
    }


def _normalize_customer_record(customer: CustomerInput) -> dict[str, Any]:
    record = customer.model_dump()
    s_raw = str(record["SeniorCitizen"]).strip().lower()
    if s_raw in {"1", "1.0", "yes", "true", "y"}:
        record["SeniorCitizen"] = "Yes"
    elif s_raw in {"0", "0.0", "no", "false", "n"}:
        record["SeniorCitizen"] = "No"
    return record


def _run_single_prediction(customer: CustomerInput) -> dict[str, Any]:
    if state.pipeline is None or state.explainer is None:
        raise HTTPException(status_code=503, detail="Model artifacts are not loaded.")

    record = _normalize_customer_record(customer)
    combo_errors = validate_customer_combinations(record)
    if combo_errors:
        raise HTTPException(status_code=422, detail=combo_errors[0])

    unknown_cats: list[str] = []
    for col in config.CATEGORICAL_FEATURES:
        val = str(record.get(col, "")).strip()
        if val not in config.ALLOWED_CATEGORIES[col]:
            unknown_cats.append(f"{config.FEATURE_LABELS.get(col, col)}: '{val}'")

    df_one = pd.DataFrame([record])[config.FEATURE_COLUMNS]
    X_one_trans = state.pipeline.named_steps["preprocessor"].transform(df_one)
    explanation = state.explainer.explain_customer(df_one)
    prob = float(explanation["probability"])
    risk_level = config.get_risk_level(prob)
    risk_label = next(b["label"] for b in config.RISK_BANDS if b["key"] == risk_level)

    # Feature #5: Similar-Customer Evidence
    similar_customers = None
    unfamiliar_warning = None
    if state.neighbors is not None:
        similar_customers = find_similar_customers(
            X_one_trans,
            state.neighbors,
            exclude_customer_id=record.get("customerID"),
            k=5,
        )
        # Feature #8: Unfamiliar Customer Warning
        unfamiliar_warning = check_unfamiliar_customer(
            record,
            avg_neighbor_distance=similar_customers["avg_distance"],
            neighbor_bundle=state.neighbors,
            unknown_categories=unknown_cats,
        )

    # Feature #7: Score Confidence Range (100 bootstrap models)
    confidence_range = None
    if state.bootstrap is not None:
        confidence_range = compute_confidence_range(X_one_trans, state.bootstrap, prob)

    return {
        "probability": round(prob, 4),
        "probability_pct": round(prob * 100, 1),
        "risk_level": risk_level,
        "risk_label": risk_label,
        "predicted_churn": bool(prob >= state.classification_threshold),
        "classification_threshold": state.classification_threshold,
        "monthly_revenue_at_risk": round(prob * float(record["MonthlyCharges"]), 2),
        "factors": explanation["factors"],
        "top_risk_factors": explanation["top_risk_factors"],
        "top_protective_factors": explanation["top_protective_factors"],
        "plain_english_summary": explanation["plain_english_summary"],
        "pattern_disclaimer": explanation["pattern_disclaimer"],
        "suggestions": explanation["suggestions"],
        "log_odds_check": explanation["log_odds_check"],
        "unknown_categories": unknown_cats,
        "similar_customers": similar_customers,
        "confidence_range": confidence_range,
        "unfamiliar_warning": unfamiliar_warning,
    }


@app.post("/api/predict")
def predict(customer: CustomerInput) -> dict[str, Any]:
    return _run_single_prediction(customer)


@app.post("/api/explain")
def explain(customer: CustomerInput) -> dict[str, Any]:
    return _run_single_prediction(customer)


# --- Feature #2: Smallest-Change Finder ---
class SmallestChangeRequest(BaseModel):
    profile: CustomerInput
    price_deltas: dict[str, dict[str, float]] | None = None
    max_changes: int = Field(default=3, ge=1, le=3)


@app.post("/api/smallest-change")
def smallest_change(req: SmallestChangeRequest) -> dict[str, Any]:
    if state.pipeline is None:
        raise HTTPException(status_code=503, detail="Model is not loaded.")
    record = _normalize_customer_record(req.profile)
    combo_errors = validate_customer_combinations(record)
    if combo_errors:
        raise HTTPException(status_code=422, detail=combo_errors[0])
    return find_smallest_change(
        record,
        state.pipeline,
        price_deltas=req.price_deltas,
        max_changes=req.max_changes,
    )


# --- Batch Score (includes #9 Data Drift automatically!) ---
@app.post("/api/score-batch", response_model=BatchScoreResponse)
async def score_batch(file: UploadFile = File(...)) -> dict[str, Any]:
    if state.pipeline is None:
        raise HTTPException(status_code=503, detail="Model is not loaded yet.")
    raw_bytes = await _read_upload_bytes(file)
    filename = (file.filename or "upload.csv").strip()
    raw_df = parse_csv_bytes(raw_bytes)
    cleaned_df, _y, report = clean_telco_dataframe(raw_df, require_target=False)
    scored_df = _score_dataframe(cleaned_df)
    summary = compute_dataset_summary(
        scored_df,
        classification_threshold=state.classification_threshold,
        is_synthetic=False,
        source_name=f"Uploaded CSV ({filename})",
    )
    row_errors = report.pop("row_errors", [])
    return {
        "rows": _df_to_scored_rows(scored_df),
        "summary": summary,
        "quality": report,
        "errors": row_errors[:100],
    }


# --- Feature #1: Retention Budget Optimizer ---
class BudgetRequest(BaseModel):
    budget: float = Field(default=5000.0, ge=0, le=10_000_000)
    offer_cost: float = Field(default=25.0, gt=0, le=100_000)
    success_rate: float = Field(default=0.25, gt=0, le=1.0)
    months_kept: float = Field(default=6.0, gt=0, le=60)
    min_risk_level: str = Field(default="Medium")
    rows: list[dict[str, Any]] | None = None


@app.post("/api/budget-optimize")
def budget_optimize(req: BudgetRequest) -> dict[str, Any]:
    scored_df = _resolve_active_scored_df(req.rows)
    return optimize_retention_budget(
        scored_df,
        budget=req.budget,
        offer_cost=req.offer_cost,
        success_rate=req.success_rate,
        months_kept=req.months_kept,
        min_risk_level=req.min_risk_level,
    )


# --- Feature #3: Campaign Test Lab ---
class CampaignSplitRequest(BaseModel):
    sample_size: int = Field(default=400, ge=10, le=10_000)
    seed: int = Field(default=42)
    risk_filter: str = Field(default="High")
    rows: list[dict[str, Any]] | None = None


@app.post("/api/campaign/split")
def campaign_split(req: CampaignSplitRequest) -> dict[str, Any]:
    scored_df = _resolve_active_scored_df(req.rows)
    return create_balanced_campaign_split(
        scored_df,
        sample_size=req.sample_size,
        seed=req.seed,
        risk_filter=req.risk_filter,
    )


@app.post("/api/campaign/analyze")
async def campaign_analyze(file: UploadFile = File(...)) -> dict[str, Any]:
    raw_bytes = await _read_upload_bytes(file)
    df = parse_csv_bytes(raw_bytes)
    return analyze_campaign_outcomes(df, is_synthetic_demo=False)


@app.get("/api/campaign/demo")
def campaign_demo() -> dict[str, Any]:
    return make_synthetic_campaign_demo(seed=config.RANDOM_SEED)


# --- Feature #4: Reason-Based Risk Groups ---
class ClustersRequest(BaseModel):
    min_risk_level: str = Field(default="Medium")
    rows: list[dict[str, Any]] | None = None


@app.post("/api/clusters")
def reason_clusters(req: ClustersRequest) -> dict[str, Any]:
    if state.explainer is None:
        raise HTTPException(status_code=503, detail="SHAP explainer is not loaded.")
    scored_df = _resolve_active_scored_df(req.rows)
    return compute_reason_based_clusters(
        scored_df,
        state.explainer,
        min_risk_level=req.min_risk_level,
    )


# --- Feature #6: Churn Timing Curves ---
@app.get("/api/survival")
def get_survival() -> dict[str, Any]:
    if not state.survival:
        raise HTTPException(status_code=503, detail="Survival curves are not available.")
    return state.survival


# --- Feature #9: Data Drift Monitor ---
class DriftRequest(BaseModel):
    rows: list[dict[str, Any]] | None = None


@app.post("/api/drift")
def data_drift(req: DriftRequest) -> dict[str, Any]:
    if not state.drift_baseline:
        raise HTTPException(status_code=503, detail="Drift baseline is not available.")
    df = _resolve_active_scored_df(req.rows)
    return compute_data_drift(df, state.drift_baseline, min_rows=50)


# --- Feature #10: Fairness Check ---
@app.get("/api/fairness")
def get_fairness() -> dict[str, Any]:
    if not state.fairness:
        raise HTTPException(status_code=503, detail="Fairness audit is not available.")
    return state.fairness


# --- Feature #11: Portfolio Scenario Lab ---
class ScenarioRequest(BaseModel):
    filter_contract: str | None = None
    filter_risk: str | None = None
    filter_internet: str | None = None
    filter_payment: str | None = None
    change_feature: str = "Contract"
    change_value: str = "One year"
    adoption_rate: float = Field(default=0.30, gt=0, le=1.0)
    price_delta: float | None = None
    rows: list[dict[str, Any]] | None = None


@app.post("/api/scenario")
def portfolio_scenario(req: ScenarioRequest) -> dict[str, Any]:
    if state.pipeline is None:
        raise HTTPException(status_code=503, detail="Model is not loaded.")
    scored_df = _resolve_active_scored_df(req.rows)
    return run_portfolio_scenario(
        scored_df,
        state.pipeline,
        filter_contract=req.filter_contract,
        filter_risk=req.filter_risk,
        filter_internet=req.filter_internet,
        filter_payment=req.filter_payment,
        change_feature=req.change_feature,
        change_value=req.change_value,
        adoption_rate=req.adoption_rate,
        price_delta=req.price_delta,
    )


# --- Feature #12: Smart Column Mapper ---
@app.post("/api/mapper/suggest")
async def mapper_suggest(file: UploadFile = File(...)) -> dict[str, Any]:
    raw_bytes = await _read_upload_bytes(file)
    raw_df = parse_csv_bytes(raw_bytes)
    return suggest_column_mapping(raw_df)


@app.post("/api/mapper/apply")
async def mapper_apply(
    file: UploadFile = File(...),
    column_map_json: str = Form(...),
    value_map_json: str = Form(default="{}"),
) -> dict[str, Any]:
    if state.pipeline is None:
        raise HTTPException(status_code=503, detail="Model is not loaded yet.")
    raw_bytes = await _read_upload_bytes(file)
    filename = (file.filename or "mapped-upload.csv").strip()
    raw_df = parse_csv_bytes(raw_bytes)

    try:
        col_map = json.loads(column_map_json)
        val_map = json.loads(value_map_json) if value_map_json else {}
    except json.JSONDecodeError as exc:
        raise DataValidationError(f"Invalid mapping JSON: {exc}") from exc

    mapped_df = apply_column_and_value_mapping(raw_df, col_map, val_map)
    cleaned_df, _y, report = clean_telco_dataframe(mapped_df, require_target=False)
    scored_df = _score_dataframe(cleaned_df)
    summary = compute_dataset_summary(
        scored_df,
        classification_threshold=state.classification_threshold,
        is_synthetic=False,
        source_name=f"Mapped CSV ({filename})",
    )
    row_errors = report.pop("row_errors", [])
    return {
        "rows": _df_to_scored_rows(scored_df),
        "summary": summary,
        "quality": report,
        "errors": row_errors[:100],
    }
