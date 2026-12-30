"""Central configuration and business logic rules for StayWise."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

# Paths
BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BACKEND_DIR.parent
DATA_DIR = PROJECT_ROOT / "data"
ARTIFACTS_DIR = BACKEND_DIR / "artifacts"

DATASET_FILENAME = "Telco-Customer-Churn.csv"
DATASET_PATH = DATA_DIR / DATASET_FILENAME
DATASET_SOURCE_NAME = "IBM Telco Customer Churn"
DATASET_SOURCE_URL = (
    "https://raw.githubusercontent.com/IBM/telco-customer-churn-on-icp4d/master/data/Telco-Customer-Churn.csv"
)
IS_SYNTHETIC_DEFAULT = False

MODEL_PATH = ARTIFACTS_DIR / "model.joblib"
METRICS_PATH = ARTIFACTS_DIR / "metrics.json"
DATA_REPORT_PATH = ARTIFACTS_DIR / "data_report.json"
EXPLAINER_PATH = ARTIFACTS_DIR / "explainer.joblib"
SAMPLE_PROFILES_PATH = ARTIFACTS_DIR / "sample_profiles.json"
ADVANCED_PATH = ARTIFACTS_DIR / "advanced.joblib"
SURVIVAL_PATH = ARTIFACTS_DIR / "survival.json"
FAIRNESS_PATH = ARTIFACTS_DIR / "fairness.json"
DRIFT_BASELINE_PATH = ARTIFACTS_DIR / "drift_baseline.json"

# Modeling constants
RANDOM_SEED = 42
TEST_SIZE = 0.20
CV_FOLDS = 5

# Upload and validation limits
MAX_UPLOAD_BYTES = 5 * 1024 * 1024  # 5 MB
MAX_ROWS = 10_000

# API version
APP_NAME = "StayWise API"
APP_VERSION = "1.0.0"

# CORS (comma-separated origins via environment variable)
DEFAULT_ALLOWED_ORIGINS = "http://localhost:3000,http://127.0.0.1:3000"


def get_allowed_origins() -> list[str]:
    raw = os.getenv("ALLOWED_ORIGINS", DEFAULT_ALLOWED_ORIGINS)
    origins = [origin.strip().rstrip("/") for origin in raw.split(",") if origin.strip()]
    return origins or ["http://localhost:3000"]


# Risk level thresholds (business logic, separate from yes/no ML threshold)
RISK_LOW_MAX = 0.30     # Low: probability < 30%
RISK_MEDIUM_MAX = 0.60  # Medium: 30% <= probability < 60%, High: >= 60%

RISK_BANDS: list[dict[str, Any]] = [
    {
        "key": "Low",
        "label": "Low risk",
        "min": 0.0,
        "max": RISK_LOW_MAX,
        "description": "Below 30% predicted chance of leaving.",
    },
    {
        "key": "Medium",
        "label": "Medium risk",
        "min": RISK_LOW_MAX,
        "max": RISK_MEDIUM_MAX,
        "description": "Between 30% and under 60% predicted chance of leaving.",
    },
    {
        "key": "High",
        "label": "High risk",
        "min": RISK_MEDIUM_MAX,
        "max": 1.0,
        "description": "60% or higher predicted chance of leaving.",
    },
]


def get_risk_level(probability: float) -> str:
    """Map predicted churn probability [0, 1] to Low, Medium, or High."""
    if probability < RISK_LOW_MAX:
        return "Low"
    if probability < RISK_MEDIUM_MAX:
        return "Medium"
    return "High"


# Columns & target definitions
ID_COL = "customerID"
TARGET_COL = "Churn"

# Known leakage columns that reveal the answer and must never be model features
LEAKAGE_COLUMNS = {
    "churn",
    "churnvalue",
    "churn_value",
    "churnlabel",
    "churn_label",
    "churnscore",
    "churn_score",
    "churnreason",
    "churn_reason",
    "customerstatus",
    "customer_status",
    "exited",
    "attrition",
    "retentionoutcome",
    "retention_outcome",
    "probability",
    "predicted_churn",
    "risk_level",
}

NUMERIC_FEATURES: list[str] = [
    "tenure",
    "MonthlyCharges",
    "TotalCharges",
]

CATEGORICAL_FEATURES: list[str] = [
    "gender",
    "SeniorCitizen",
    "Partner",
    "Dependents",
    "PhoneService",
    "MultipleLines",
    "InternetService",
    "OnlineSecurity",
    "OnlineBackup",
    "DeviceProtection",
    "TechSupport",
    "StreamingTV",
    "StreamingMovies",
    "Contract",
    "PaperlessBilling",
    "PaymentMethod",
]

FEATURE_COLUMNS: list[str] = NUMERIC_FEATURES + CATEGORICAL_FEATURES
EXPECTED_UPLOAD_COLUMNS: list[str] = [ID_COL] + FEATURE_COLUMNS

INTERNET_ADDON_COLUMNS: list[str] = [
    "OnlineSecurity",
    "OnlineBackup",
    "DeviceProtection",
    "TechSupport",
    "StreamingTV",
    "StreamingMovies",
]

ALLOWED_CATEGORIES: dict[str, list[str]] = {
    "gender": ["Female", "Male"],
    "SeniorCitizen": ["No", "Yes"],
    "Partner": ["No", "Yes"],
    "Dependents": ["No", "Yes"],
    "PhoneService": ["No", "Yes"],
    "MultipleLines": ["No", "Yes", "No phone service"],
    "InternetService": ["DSL", "Fiber optic", "No"],
    "OnlineSecurity": ["No", "Yes", "No internet service"],
    "OnlineBackup": ["No", "Yes", "No internet service"],
    "DeviceProtection": ["No", "Yes", "No internet service"],
    "TechSupport": ["No", "Yes", "No internet service"],
    "StreamingTV": ["No", "Yes", "No internet service"],
    "StreamingMovies": ["No", "Yes", "No internet service"],
    "Contract": ["Month-to-month", "One year", "Two year"],
    "PaperlessBilling": ["No", "Yes"],
    "PaymentMethod": [
        "Electronic check",
        "Mailed check",
        "Bank transfer (automatic)",
        "Credit card (automatic)",
    ],
}

NUMERIC_CONSTRAINTS: dict[str, dict[str, float]] = {
    "tenure": {"min": 0.0, "max": 120.0},
    "MonthlyCharges": {"min": 0.0, "max": 500.0},
    "TotalCharges": {"min": 0.0, "max": 50000.0},
}

FEATURE_LABELS: dict[str, str] = {
    "gender": "Gender",
    "SeniorCitizen": "Senior citizen",
    "Partner": "Has partner",
    "Dependents": "Has dependents",
    "tenure": "Months as customer",
    "PhoneService": "Phone service",
    "MultipleLines": "Multiple phone lines",
    "InternetService": "Internet type",
    "OnlineSecurity": "Online security add-on",
    "OnlineBackup": "Online backup add-on",
    "DeviceProtection": "Device protection add-on",
    "TechSupport": "Tech support add-on",
    "StreamingTV": "Streaming TV add-on",
    "StreamingMovies": "Streaming movies add-on",
    "Contract": "Contract length",
    "PaperlessBilling": "Paperless billing",
    "PaymentMethod": "Payment method",
    "MonthlyCharges": "Monthly bill ($)",
    "TotalCharges": "Total billed ($)",
}

FEATURE_GROUPS: list[dict[str, Any]] = [
    {
        "id": "account",
        "title": "Account & Relationship",
        "description": "How long the customer has been with you and how they pay.",
        "fields": ["tenure", "Contract", "PaymentMethod", "PaperlessBilling"],
    },
    {
        "id": "billing",
        "title": "Billing",
        "description": "Current monthly bill and lifetime charges so far.",
        "fields": ["MonthlyCharges", "TotalCharges"],
    },
    {
        "id": "services",
        "title": "Services & Add-ons",
        "description": "Core phone/internet plan and optional support or streaming add-ons.",
        "fields": [
            "PhoneService",
            "MultipleLines",
            "InternetService",
            "OnlineSecurity",
            "OnlineBackup",
            "DeviceProtection",
            "TechSupport",
            "StreamingTV",
            "StreamingMovies",
        ],
    },
    {
        "id": "profile",
        "title": "Customer Profile",
        "description": "Household attributes recorded in the dataset.",
        "fields": ["gender", "SeniorCitizen", "Partner", "Dependents"],
    },
]

TENURE_GROUPS: list[dict[str, Any]] = [
    {"label": "0-12 mo", "min": 0, "max": 12},
    {"label": "13-24 mo", "min": 13, "max": 24},
    {"label": "25-48 mo", "min": 25, "max": 48},
    {"label": "49+ mo", "min": 49, "max": 1000},
]


def get_strength_label(abs_shap: float) -> str:
    """Translate absolute log-odds contribution into plain words (never % points)."""
    if abs_shap >= 0.60:
        return "Strong"
    if abs_shap >= 0.25:
        return "Moderate"
    if abs_shap >= 0.08:
        return "Slight"
    return "Minimal"


# Retention suggestions tied directly to factors pushing churn risk up.
# Every suggestion is explicitly labeled as an "idea to test", never a guarantee.
RETENTION_SUGGESTIONS: dict[str, dict[str, str]] = {
    "Contract": {
        "title": "Offer a 1-year or 2-year plan",
        "action": "Test a small loyalty discount or price-lock offer to move month-to-month customers onto a yearly contract.",
        "tag": "Idea to test",
    },
    "tenure": {
        "title": "Strengthen early onboarding",
        "action": "Send a friendly 30/60/90-day check-in with setup tips and a direct support contact for newer customers.",
        "tag": "Idea to test",
    },
    "InternetService": {
        "title": "Check service quality and plan fit",
        "action": "For fiber optic customers, test a proactive speed/reliability check or bundle pricing review.",
        "tag": "Idea to test",
    },
    "PaymentMethod": {
        "title": "Invite switch to auto-pay",
        "action": "Offer a one-time bill credit to customers using electronic checks if they move to automatic bank or card payments.",
        "tag": "Idea to test",
    },
    "TechSupport": {
        "title": "Trial free tech support",
        "action": "Test a 3-month complimentary tech support add-on so issues get resolved quickly before frustration builds.",
        "tag": "Idea to test",
    },
    "OnlineSecurity": {
        "title": "Bundle online security",
        "action": "Offer a low-cost security add-on trial to internet customers who currently do not have protection.",
        "tag": "Idea to test",
    },
    "PaperlessBilling": {
        "title": "Improve bill clarity",
        "action": "Send clearer monthly bill summaries with upcoming renewal notices and an easy billing-question link.",
        "tag": "Idea to test",
    },
    "MonthlyCharges": {
        "title": "Review bill value",
        "action": "Share a personalized plan check-up to confirm they are not paying for unused features or can save with a bundle.",
        "tag": "Idea to test",
    },
    "TotalCharges": {
        "title": "Recognize cumulative spend",
        "action": "Highlight loyalty perks or reward credits matched to what the customer has already invested with you.",
        "tag": "Idea to test",
    },
    "SeniorCitizen": {
        "title": "Offer guided concierge support",
        "action": "Test dedicated phone support and simplified billing guides tailored for customers who prefer live help.",
        "tag": "Idea to test",
    },
    "OnlineBackup": {
        "title": "Promote backup add-on value",
        "action": "Test an introductory cloud backup trial to make the overall service more useful day to day.",
        "tag": "Idea to test",
    },
    "DeviceProtection": {
        "title": "Introduce device protection",
        "action": "Offer a simple protection plan option during service updates or hardware checks.",
        "tag": "Idea to test",
    },
    "MultipleLines": {
        "title": "Review multi-line discounts",
        "action": "Check whether a family or multi-line bundle gives better overall value per line.",
        "tag": "Idea to test",
    },
    "StreamingTV": {
        "title": "Check entertainment bundle fit",
        "action": "Ask whether current TV add-ons match their usage and suggest a simpler tier if not.",
        "tag": "Idea to test",
    },
    "StreamingMovies": {
        "title": "Check movie add-on fit",
        "action": "Review whether streaming movie add-ons add enough value relative to the monthly bill.",
        "tag": "Idea to test",
    },
    "Partner": {
        "title": "Offer household sharing options",
        "action": "Test a shared household perk or referral credit for single-account customers.",
        "tag": "Idea to test",
    },
    "Dependents": {
        "title": "Tailor plan flexibility",
        "action": "Highlight flexible plan tiers and easy pause/upgrade options that fit solo households.",
        "tag": "Idea to test",
    },
}

DEFAULT_RETENTION_SUGGESTION: dict[str, str] = {
    "title": "Schedule a quick check-in",
    "action": "Test a short satisfaction survey or personalized outreach call to uncover needs before renewal.",
    "tag": "Idea to test",
}
