"""Pydantic schemas for StayWise API requests and responses."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class CustomerInput(BaseModel):
    """Single customer profile used for churn prediction and explanation."""

    model_config = ConfigDict(extra="ignore", populate_by_name=True)

    customerID: str | None = Field(default=None, description="Optional customer identifier (never used as a feature).")
    gender: str
    SeniorCitizen: str | int
    Partner: str
    Dependents: str
    tenure: float = Field(..., ge=0, le=120)
    PhoneService: str
    MultipleLines: str
    InternetService: str
    OnlineSecurity: str
    OnlineBackup: str
    DeviceProtection: str
    TechSupport: str
    StreamingTV: str
    StreamingMovies: str
    Contract: str
    PaperlessBilling: str
    PaymentMethod: str
    MonthlyCharges: float = Field(..., ge=0, le=500)
    TotalCharges: float = Field(..., ge=0, le=50000)


class FactorExplanation(BaseModel):
    feature: str
    label: str
    value: Any
    shap_value: float = Field(
        ...,
        description="Grouped log-odds contribution (not percentage points).",
    )
    direction: Literal["raises_risk", "lowers_risk", "neutral"]
    strength: Literal["Strong", "Moderate", "Slight", "Minimal"]
    relative_magnitude: float = Field(..., ge=0, le=1)
    plain_text: str


class RetentionSuggestion(BaseModel):
    feature: str
    feature_label: str
    title: str
    action: str
    tag: str = "Idea to test"


class LogOddsCheck(BaseModel):
    base_value: float
    shap_sum: float
    reconstructed_log_odds: float
    model_log_odds: float
    abs_error: float
    verified: bool


class PredictResponse(BaseModel):
    probability: float
    probability_pct: float
    risk_level: Literal["Low", "Medium", "High"]
    risk_label: str
    predicted_churn: bool
    classification_threshold: float
    monthly_revenue_at_risk: float
    factors: list[FactorExplanation]
    top_risk_factors: list[FactorExplanation]
    top_protective_factors: list[FactorExplanation]
    plain_english_summary: str
    pattern_disclaimer: str
    suggestions: list[RetentionSuggestion]
    log_odds_check: LogOddsCheck
    unknown_categories: list[str] = Field(default_factory=list)


class RowError(BaseModel):
    row: int
    customerID: str | None = None
    column: str | None = None
    message: str


class QualityReport(BaseModel):
    total_rows_received: int
    valid_rows_scored: int
    skipped_rows: int
    duplicate_rows: int
    blank_total_charges_fixed: int
    missing_values_by_column: dict[str, int]
    unknown_categories_by_column: dict[str, list[str]]
    has_churn_column: bool
    churn_count: int | None = None
    churn_rate: float | None = None
    required_columns_present: list[str]
    missing_columns: list[str]
    extra_columns: list[str]
    leakage_columns_excluded: list[str]
    warnings: list[str] = Field(default_factory=list)


class InsightItem(BaseModel):
    id: str
    title: str
    description: str
    metric_value: str
    filter_hint: dict[str, Any]


class SegmentStat(BaseModel):
    label: str
    total: int
    avg_probability: float
    high_risk_count: int
    actual_churn_count: int | None = None
    actual_churn_rate: float | None = None


class RiskBreakdownItem(BaseModel):
    risk_level: Literal["Low", "Medium", "High"]
    label: str
    count: int
    share: float
    revenue_at_risk: float


class DatasetSummary(BaseModel):
    total_customers: int
    has_actual_churn: bool
    actual_churn_count: int | None = None
    actual_churn_rate: float | None = None
    predicted_churn_count: int
    predicted_churn_rate: float
    avg_predicted_probability: float
    high_risk_count: int
    medium_risk_count: int
    low_risk_count: int
    total_monthly_revenue: float
    monthly_revenue_at_risk: float
    classification_threshold: float
    is_synthetic: bool
    source_name: str
    has_dates: bool = False
    risk_breakdown: list[RiskBreakdownItem]
    by_tenure: list[SegmentStat]
    by_contract: list[SegmentStat]
    by_payment_method: list[SegmentStat]
    insights: list[InsightItem]


class ScoredRow(BaseModel):
    customerID: str
    gender: str
    SeniorCitizen: str
    Partner: str
    Dependents: str
    tenure: float
    PhoneService: str
    MultipleLines: str
    InternetService: str
    OnlineSecurity: str
    OnlineBackup: str
    DeviceProtection: str
    TechSupport: str
    StreamingTV: str
    StreamingMovies: str
    Contract: str
    PaperlessBilling: str
    PaymentMethod: str
    MonthlyCharges: float
    TotalCharges: float
    Churn: str | None = None
    probability: float
    probability_pct: float
    risk_level: Literal["Low", "Medium", "High"]
    predicted_churn: bool
    revenue_at_risk: float


class BatchScoreResponse(BaseModel):
    rows: list[ScoredRow]
    summary: DatasetSummary
    quality: QualityReport
    errors: list[RowError]


class HealthResponse(BaseModel):
    status: str
    app_name: str
    version: str
    model_loaded: bool
    dataset_loaded: bool
    is_synthetic: bool
    source_name: str
    classification_threshold: float | None = None
