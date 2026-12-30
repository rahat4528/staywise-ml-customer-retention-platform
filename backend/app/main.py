"""FastAPI backend for StayWise — explainable customer churn analytics platform."""

from __future__ import annotations

import csv
import io
import json
from contextlib import asynccontextmanager
from typing import Any

import joblib
import pandas as pd
from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse, StreamingResponse

from . import config
from .data import (
    DataValidationError,
    clean_telco_dataframe,
    compute_dataset_summary,
    load_sample_dataset,
    parse_csv_bytes,
    validate_customer_combinations,
)
from .schemas import (
    BatchScoreResponse,
    CustomerInput,
    HealthResponse,
    PredictResponse,
)


class AppState:
    pipeline: Any = None
    explainer: Any = None
    metrics: dict[str, Any] = {}
    data_report: dict[str, Any] = {}
    sample_profiles: list[dict[str, Any]] = []
    sample_df: pd.DataFrame | None = None
    sample_scored_df: pd.DataFrame | None = None
    sample_summary: dict[str, Any] | None = None
    sample_quality: dict[str, Any] | None = None
    is_synthetic: bool = config.IS_SYNTHETIC_DEFAULT
    classification_threshold: float = 0.50


state = AppState()


def _score_dataframe(df: pd.DataFrame) -> pd.DataFrame:
    """Attach probability, risk level, predicted churn, and revenue at risk to a cleaned DataFrame."""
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
    """Convert scored DataFrame into JSON-safe list of dicts."""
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
    # Use to_dict(orient="records") for speed on 7,043 rows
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


def load_artifacts() -> None:
    """Load trained model, SHAP explainer, metrics, and pre-score sample dataset."""
    if config.MODEL_PATH.exists():
        state.pipeline = joblib.load(config.MODEL_PATH)
    if config.EXPLAINER_PATH.exists():
        state.explainer = joblib.load(config.EXPLAINER_PATH)
    if config.METRICS_PATH.exists():
        state.metrics = json.loads(config.METRICS_PATH.read_text(encoding="utf-8"))
        state.classification_threshold = float(state.metrics.get("selected_threshold", 0.50))
    if config.DATA_REPORT_PATH.exists():
        state.data_report = json.loads(config.DATA_REPORT_PATH.read_text(encoding="utf-8"))
    if config.SAMPLE_PROFILES_PATH.exists():
        state.sample_profiles = json.loads(config.SAMPLE_PROFILES_PATH.read_text(encoding="utf-8"))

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
    description="Explainable customer churn prediction API powered by Logistic Regression and SHAP.",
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
    return JSONResponse(
        status_code=400,
        content={"detail": exc.message, "details": exc.details},
    )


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
    """Return a clean CSV template with 3 example customer rows (no Churn column required)."""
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


def _run_single_prediction(customer: CustomerInput) -> dict[str, Any]:
    if state.pipeline is None or state.explainer is None:
        raise HTTPException(status_code=503, detail="Model artifacts are not loaded.")

    record = customer.model_dump()
    # Normalize SeniorCitizen to Yes/No
    s_raw = str(record["SeniorCitizen"]).strip().lower()
    if s_raw in {"1", "1.0", "yes", "true", "y"}:
        record["SeniorCitizen"] = "Yes"
    elif s_raw in {"0", "0.0", "no", "false", "n"}:
        record["SeniorCitizen"] = "No"

    # Block impossible service combinations
    combo_errors = validate_customer_combinations(record)
    if combo_errors:
        raise HTTPException(status_code=422, detail=combo_errors[0])

    # Identify unknown categories (model handles them safely via handle_unknown="ignore")
    unknown_cats: list[str] = []
    for col in config.CATEGORICAL_FEATURES:
        val = str(record.get(col, "")).strip()
        if val not in config.ALLOWED_CATEGORIES[col]:
            unknown_cats.append(f"{config.FEATURE_LABELS.get(col, col)}: '{val}'")

    df_one = pd.DataFrame([record])[config.FEATURE_COLUMNS]
    explanation = state.explainer.explain_customer(df_one)
    prob = float(explanation["probability"])
    risk_level = config.get_risk_level(prob)
    risk_label = next(b["label"] for b in config.RISK_BANDS if b["key"] == risk_level)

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
    }


@app.post("/api/predict", response_model=PredictResponse)
def predict(customer: CustomerInput) -> dict[str, Any]:
    return _run_single_prediction(customer)


@app.post("/api/explain", response_model=PredictResponse)
def explain(customer: CustomerInput) -> dict[str, Any]:
    return _run_single_prediction(customer)


@app.post("/api/score-batch", response_model=BatchScoreResponse)
async def score_batch(file: UploadFile = File(...)) -> dict[str, Any]:
    if state.pipeline is None:
        raise HTTPException(status_code=503, detail="Model is not loaded yet.")

    # Never store uploaded files to disk — read strictly in memory
    filename = (file.filename or "upload.csv").strip()
    if filename and not filename.lower().endswith(".csv"):
        raise DataValidationError("Please upload a .csv file.")

    # Read up to MAX_UPLOAD_BYTES + 1 to reject oversized files cleanly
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
    raw_bytes = b"".join(chunks)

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
