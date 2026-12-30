"""Data loading, cleaning, validation, and analytics summary helpers."""

from __future__ import annotations

import io
import json
from typing import Any

import numpy as np
import pandas as pd

from . import config


class DataValidationError(ValueError):
    """Raised when uploaded CSV or customer input fails validation."""

    def __init__(self, message: str, details: dict[str, Any] | None = None):
        super().__init__(message)
        self.message = message
        self.details = details or {}


def normalize_senior_citizen(val: Any) -> str:
    """Normalize SeniorCitizen values (0/1, '0'/'1', 'No'/'Yes') to 'No'/'Yes'."""
    if pd.isna(val):
        return np.nan  # type: ignore[return-value]
    s = str(val).strip().lower()
    if s in {"1", "1.0", "yes", "true", "y"}:
        return "Yes"
    if s in {"0", "0.0", "no", "false", "n"}:
        return "No"
    return str(val).strip()


def normalize_churn_target(val: Any) -> int | None:
    """Convert churn target strings/numbers to 1 (Yes) or 0 (No)."""
    if pd.isna(val):
        return None
    s = str(val).strip().lower()
    if s in {"yes", "1", "1.0", "true", "y", "churned"}:
        return 1
    if s in {"no", "0", "0.0", "false", "n", "retained", "stayed"}:
        return 0
    return None


def validate_customer_combinations(record: dict[str, Any]) -> list[str]:
    """Block impossible service combinations on the single-profile form."""
    errors: list[str] = []
    internet = str(record.get("InternetService", "")).strip()
    phone = str(record.get("PhoneService", "")).strip()
    multiple_lines = str(record.get("MultipleLines", "")).strip()

    if internet == "No":
        bad_addons = [
            config.FEATURE_LABELS.get(col, col)
            for col in config.INTERNET_ADDON_COLUMNS
            if str(record.get(col, "")).strip() == "Yes"
        ]
        if bad_addons:
            errors.append(
                f"Impossible combination: internet service is 'No', but these internet add-ons are 'Yes': {', '.join(bad_addons)}."
            )
    else:
        bad_no_net = [
            config.FEATURE_LABELS.get(col, col)
            for col in config.INTERNET_ADDON_COLUMNS
            if str(record.get(col, "")).strip() == "No internet service"
        ]
        if bad_no_net:
            errors.append(
                f"Impossible combination: internet service is '{internet}', so these add-ons cannot be 'No internet service': {', '.join(bad_no_net)}."
            )

    if phone == "No" and multiple_lines == "Yes":
        errors.append(
            "Impossible combination: phone service is 'No', so multiple phone lines cannot be 'Yes'."
        )
    if phone == "Yes" and multiple_lines == "No phone service":
        errors.append(
            "Impossible combination: phone service is 'Yes', so multiple phone lines cannot be 'No phone service'."
        )

    tenure = record.get("tenure")
    monthly = record.get("MonthlyCharges")
    total = record.get("TotalCharges")
    try:
        if tenure is not None and float(tenure) == 0 and total is not None and float(total) > 0:
            # Soft note only if absurdly inconsistent? Keep strict on service combos only.
            pass
    except (TypeError, ValueError):
        pass

    return errors


def detect_leakage_columns(columns: list[str]) -> list[str]:
    """Identify columns that reveal the target answer (excluding standard Churn)."""
    found: list[str] = []
    for col in columns:
        norm = col.strip().lower()
        if col == config.TARGET_COL:
            continue
        if norm in config.LEAKAGE_COLUMNS or (
            "churn" in norm and norm not in {"churn"}
        ):
            found.append(col)
    return found


def clean_telco_dataframe(
    raw_df: pd.DataFrame,
    require_target: bool = False,
) -> tuple[pd.DataFrame, pd.Series | None, dict[str, Any]]:
    """Clean a raw IBM Telco-format DataFrame for training or scoring.

    Returns:
        (cleaned_df, target_series_or_none, report_dict)
    """
    df = raw_df.copy()
    df.columns = [str(c).strip() for c in df.columns]

    total_received = int(len(df))
    duplicate_rows = int(df.duplicated().sum())
    if duplicate_rows > 0:
        df = df.drop_duplicates().reset_index(drop=True)

    # Strip whitespace in object/string columns
    for col in df.columns:
        if pd.api.types.is_object_dtype(df[col]) or pd.api.types.is_string_dtype(df[col]):
            df[col] = df[col].map(lambda x: x.strip() if isinstance(x, str) else x)
            df[col] = df[col].replace({"": np.nan, "null": np.nan, "NULL": np.nan, "None": np.nan, "N/A": np.nan})

    # Detect leakage columns (must never enter model features)
    leakage_cols = detect_leakage_columns(list(df.columns))

    # Check required feature columns
    required_present = [c for c in config.FEATURE_COLUMNS if c in df.columns]
    missing_cols = [c for c in config.FEATURE_COLUMNS if c not in df.columns]
    known_cols = set(config.EXPECTED_UPLOAD_COLUMNS + [config.TARGET_COL])
    extra_cols = [c for c in df.columns if c not in known_cols]

    if missing_cols:
        raise DataValidationError(
            f"Missing required column(s): {', '.join(missing_cols)}. Download the CSV template to see the exact format.",
            details={"missing_columns": missing_cols, "required_columns": config.FEATURE_COLUMNS},
        )

    # Ensure customerID exists (create fallback IDs if omitted in CSV)
    if config.ID_COL not in df.columns:
        df[config.ID_COL] = [f"CUST-{i + 1:05d}" for i in range(len(df))]
    else:
        df[config.ID_COL] = df[config.ID_COL].fillna(
            pd.Series([f"CUST-{i + 1:05d}" for i in range(len(df))], index=df.index)
        ).astype(str)

    # Track missing values before cleaning numeric fixes
    missing_before: dict[str, int] = {}
    for col in config.FEATURE_COLUMNS:
        cnt = int(df[col].isna().sum())
        if cnt > 0:
            missing_before[col] = cnt

    # Convert numeric columns
    row_errors: list[dict[str, Any]] = []
    valid_mask = pd.Series(True, index=df.index)

    # First handle tenure so we know where tenure == 0 for blank TotalCharges
    tenure_num = pd.to_numeric(df["tenure"], errors="coerce")
    bad_tenure = df["tenure"].notna() & tenure_num.isna()
    for idx in df.index[bad_tenure]:
        row_errors.append({
            "row": int(idx) + 2,
            "customerID": str(df.at[idx, config.ID_COL]),
            "column": "tenure",
            "message": f"Invalid number '{df.at[idx, 'tenure']}' for tenure.",
        })
        valid_mask.at[idx] = False

    neg_tenure = tenure_num.notna() & (tenure_num < 0)
    for idx in df.index[neg_tenure]:
        row_errors.append({
            "row": int(idx) + 2,
            "customerID": str(df.at[idx, config.ID_COL]),
            "column": "tenure",
            "message": f"Negative tenure ({df.at[idx, 'tenure']}) is not allowed.",
        })
        valid_mask.at[idx] = False
    df["tenure"] = tenure_num

    # MonthlyCharges
    monthly_num = pd.to_numeric(df["MonthlyCharges"], errors="coerce")
    bad_monthly = df["MonthlyCharges"].notna() & monthly_num.isna()
    for idx in df.index[bad_monthly]:
        row_errors.append({
            "row": int(idx) + 2,
            "customerID": str(df.at[idx, config.ID_COL]),
            "column": "MonthlyCharges",
            "message": f"Invalid number '{df.at[idx, 'MonthlyCharges']}' for MonthlyCharges.",
        })
        valid_mask.at[idx] = False
    neg_monthly = monthly_num.notna() & (monthly_num < 0)
    for idx in df.index[neg_monthly]:
        row_errors.append({
            "row": int(idx) + 2,
            "customerID": str(df.at[idx, config.ID_COL]),
            "column": "MonthlyCharges",
            "message": f"Negative MonthlyCharges ({df.at[idx, 'MonthlyCharges']}) is not allowed.",
        })
        valid_mask.at[idx] = False
    df["MonthlyCharges"] = monthly_num

    # TotalCharges: blank values become 0.0 where tenure == 0
    total_raw_missing = df["TotalCharges"].isna()
    total_num = pd.to_numeric(df["TotalCharges"], errors="coerce")
    bad_total = df["TotalCharges"].notna() & total_num.isna()
    for idx in df.index[bad_total]:
        row_errors.append({
            "row": int(idx) + 2,
            "customerID": str(df.at[idx, config.ID_COL]),
            "column": "TotalCharges",
            "message": f"Invalid number '{df.at[idx, 'TotalCharges']}' for TotalCharges.",
        })
        valid_mask.at[idx] = False
    neg_total = total_num.notna() & (total_num < 0)
    for idx in df.index[neg_total]:
        row_errors.append({
            "row": int(idx) + 2,
            "customerID": str(df.at[idx, config.ID_COL]),
            "column": "TotalCharges",
            "message": f"Negative TotalCharges ({df.at[idx, 'TotalCharges']}) is not allowed.",
        })
        valid_mask.at[idx] = False

    blank_total_tenure_zero = total_raw_missing & (df["tenure"] == 0)
    blank_total_fixed = int(blank_total_tenure_zero.sum())
    total_num = total_num.where(~blank_total_tenure_zero, 0.0)
    df["TotalCharges"] = total_num

    # Normalize SeniorCitizen to Yes/No
    df["SeniorCitizen"] = df["SeniorCitizen"].map(normalize_senior_citizen)

    # Check unknown categories (allowed — model OneHotEncoder ignores them safely)
    unknown_categories_by_col: dict[str, list[str]] = {}
    for col in config.CATEGORICAL_FEATURES:
        allowed = set(config.ALLOWED_CATEGORIES[col])
        vals = df.loc[valid_mask, col].dropna().astype(str).unique().tolist()
        unknowns = sorted([v for v in vals if v not in allowed])
        if unknowns:
            unknown_categories_by_col[col] = unknowns

    # Handle target column if present
    has_churn = config.TARGET_COL in df.columns
    target_series: pd.Series | None = None
    churn_count: int | None = None
    churn_rate: float | None = None

    if has_churn:
        mapped = df[config.TARGET_COL].map(normalize_churn_target)
        if require_target:
            bad_target = mapped.isna()
            if bad_target.any():
                valid_mask = valid_mask & (~bad_target)
        target_series = mapped.loc[valid_mask].copy()
        df[config.TARGET_COL] = mapped.map(lambda v: "Yes" if v == 1 else ("No" if v == 0 else None))
    elif require_target:
        raise DataValidationError(
            f"Target column '{config.TARGET_COL}' is required for training."
        )

    cleaned_df = df.loc[valid_mask].reset_index(drop=True)
    if target_series is not None:
        target_series = target_series.reset_index(drop=True)
        valid_target = target_series.dropna()
        if len(valid_target) > 0:
            churn_count = int(valid_target.sum())
            churn_rate = round(float(valid_target.mean()), 4)
        else:
            has_churn = False
            target_series = None

    if len(cleaned_df) == 0:
        raise DataValidationError(
            "No valid customer rows remained after checking numbers and types.",
            details={"errors": row_errors[:25]},
        )

    warnings: list[str] = []
    if blank_total_fixed > 0:
        warnings.append(
            f"Filled {blank_total_fixed} blank TotalCharges value(s) with 0 where tenure is 0."
        )
    if duplicate_rows > 0:
        warnings.append(f"Removed {duplicate_rows} duplicate row(s).")
    if extra_cols:
        warnings.append(f"Ignored extra column(s): {', '.join(extra_cols)}.")
    if leakage_cols:
        warnings.append(
            f"Excluded column(s) that could reveal the answer: {', '.join(leakage_cols)}."
        )
    if unknown_categories_by_col:
        cols_str = ", ".join(unknown_categories_by_col.keys())
        warnings.append(
            f"Found unfamiliar category value(s) in {cols_str}. The model handles these safely without crashing."
        )
    if row_errors:
        warnings.append(
            f"Skipped {int((~valid_mask).sum())} row(s) with invalid or negative numeric values."
        )

    report = {
        "total_rows_received": total_received,
        "valid_rows_scored": int(len(cleaned_df)),
        "skipped_rows": int((~valid_mask).sum()),
        "duplicate_rows": duplicate_rows,
        "blank_total_charges_fixed": blank_total_fixed,
        "missing_values_by_column": missing_before,
        "unknown_categories_by_column": unknown_categories_by_col,
        "has_churn_column": has_churn,
        "churn_count": churn_count,
        "churn_rate": churn_rate,
        "required_columns_present": required_present,
        "missing_columns": missing_cols,
        "extra_columns": extra_cols,
        "leakage_columns_excluded": leakage_cols,
        "warnings": warnings,
        "row_errors": row_errors,
    }
    return cleaned_df, target_series, report


def parse_csv_bytes(raw_bytes: bytes) -> pd.DataFrame:
    """Safely parse uploaded CSV bytes in memory (never written to disk)."""
    if not raw_bytes or len(raw_bytes.strip()) == 0:
        raise DataValidationError("The uploaded file is empty. Please choose a CSV file with customer rows.")
    if len(raw_bytes) > config.MAX_UPLOAD_BYTES:
        mb = config.MAX_UPLOAD_BYTES / (1024 * 1024)
        raise DataValidationError(
            f"File is too large ({len(raw_bytes) / (1024 * 1024):.1f} MB). Maximum allowed size is {mb:.0f} MB."
        )

    text: str | None = None
    for encoding in ("utf-8-sig", "utf-8", "latin-1"):
        try:
            text = raw_bytes.decode(encoding)
            break
        except UnicodeDecodeError:
            continue

    if text is None or not text.strip():
        raise DataValidationError("Could not read the CSV file text encoding. Please save it as UTF-8 CSV.")

    try:
        df = pd.read_csv(io.StringIO(text), dtype=str, keep_default_na=True)
    except Exception as exc:
        raise DataValidationError(
            f"Could not parse CSV file: {exc}. Make sure it uses commas and has a header row."
        ) from exc

    if df.empty or len(df.columns) == 0:
        raise DataValidationError("The CSV file has headers but no customer rows.")

    if len(df) > config.MAX_ROWS:
        raise DataValidationError(
            f"Too many rows ({len(df):,}). Please upload {config.MAX_ROWS:,} rows or fewer."
        )

    return df


def load_sample_dataset() -> tuple[pd.DataFrame, pd.Series | None, dict[str, Any], bool]:
    """Load the project dataset from disk."""
    if not config.DATASET_PATH.exists():
        raise FileNotFoundError(
            f"Dataset not found at {config.DATASET_PATH}. Run data download or synthetic generator first."
        )
    raw_df = pd.read_csv(config.DATASET_PATH, dtype=str, keep_default_na=True)
    cleaned_df, target, report = clean_telco_dataframe(raw_df, require_target=True)
    return cleaned_df, target, report, config.IS_SYNTHETIC_DEFAULT


def build_data_review_report(cleaned_df: pd.DataFrame, raw_report: dict[str, Any]) -> dict[str, Any]:
    """Create the detailed JSON data review report saved during training."""
    dtypes_summary = {col: str(cleaned_df[col].dtype) for col in config.FEATURE_COLUMNS}
    churn_counts = cleaned_df[config.TARGET_COL].value_counts(dropna=True).to_dict() if config.TARGET_COL in cleaned_df else {}
    return {
        "source_name": config.DATASET_SOURCE_NAME,
        "source_url": config.DATASET_SOURCE_URL,
        "is_synthetic": config.IS_SYNTHETIC_DEFAULT,
        "raw_rows": raw_report["total_rows_received"],
        "clean_rows": raw_report["valid_rows_scored"],
        "columns_total": len(config.EXPECTED_UPLOAD_COLUMNS) + 1,
        "feature_columns_count": len(config.FEATURE_COLUMNS),
        "target_column": config.TARGET_COL,
        "id_column_excluded": config.ID_COL,
        "leakage_columns_excluded": raw_report["leakage_columns_excluded"],
        "duplicate_rows_removed": raw_report["duplicate_rows"],
        "blank_total_charges_fixed": raw_report["blank_total_charges_fixed"],
        "missing_values_before_cleaning": raw_report["missing_values_by_column"],
        "class_balance": {
            "No": int(churn_counts.get("No", 0)),
            "Yes": int(churn_counts.get("Yes", 0)),
            "churn_rate": raw_report["churn_rate"],
        },
        "has_dates": False,
        "feature_dtypes": dtypes_summary,
        "numeric_summary": {
            col: {
                "min": round(float(cleaned_df[col].min()), 2),
                "median": round(float(cleaned_df[col].median()), 2),
                "mean": round(float(cleaned_df[col].mean()), 2),
                "max": round(float(cleaned_df[col].max()), 2),
            }
            for col in config.NUMERIC_FEATURES
        },
    }


def compute_dataset_summary(
    scored_df: pd.DataFrame,
    classification_threshold: float,
    is_synthetic: bool = False,
    source_name: str = config.DATASET_SOURCE_NAME,
) -> dict[str, Any]:
    """Compute dashboard summary stats, chart breakdowns, and plain-language insights."""
    n = int(len(scored_df))
    probs = scored_df["probability"].to_numpy(dtype=float)
    monthly = scored_df["MonthlyCharges"].fillna(0.0).to_numpy(dtype=float)
    rev_at_risk_arr = probs * monthly

    has_actual = bool(
        config.TARGET_COL in scored_df.columns
        and scored_df[config.TARGET_COL].isin(["Yes", "No"]).any()
    )
    actual_churn_count: int | None = None
    actual_churn_rate: float | None = None
    if has_actual:
        actual_mask = scored_df[config.TARGET_COL].isin(["Yes", "No"])
        actual_yes = scored_df.loc[actual_mask, config.TARGET_COL] == "Yes"
        actual_churn_count = int(actual_yes.sum())
        actual_churn_rate = round(float(actual_yes.mean()), 4)

    high_count = int((scored_df["risk_level"] == "High").sum())
    medium_count = int((scored_df["risk_level"] == "Medium").sum())
    low_count = int((scored_df["risk_level"] == "Low").sum())
    pred_count = int(scored_df["predicted_churn"].sum())

    risk_breakdown = []
    for band in config.RISK_BANDS:
        key = band["key"]
        mask = scored_df["risk_level"] == key
        cnt = int(mask.sum())
        risk_breakdown.append({
            "risk_level": key,
            "label": band["label"],
            "count": cnt,
            "share": round(cnt / n, 4) if n else 0.0,
            "revenue_at_risk": round(float(rev_at_risk_arr[mask.to_numpy()].sum()), 2),
        })

    def _segment_stats(group_series: pd.Series, ordered_labels: list[str] | None = None) -> list[dict[str, Any]]:
        labels = ordered_labels or sorted(group_series.dropna().astype(str).unique().tolist())
        out = []
        for lbl in labels:
            mask = group_series.astype(str) == str(lbl)
            total = int(mask.sum())
            if total == 0:
                continue
            sub = scored_df.loc[mask]
            act_cnt: int | None = None
            act_rate: float | None = None
            if has_actual:
                a_mask = sub[config.TARGET_COL].isin(["Yes", "No"])
                if a_mask.any():
                    a_yes = sub.loc[a_mask, config.TARGET_COL] == "Yes"
                    act_cnt = int(a_yes.sum())
                    act_rate = round(float(a_yes.mean()), 4)
            out.append({
                "label": str(lbl),
                "total": total,
                "avg_probability": round(float(sub["probability"].mean()), 4),
                "high_risk_count": int((sub["risk_level"] == "High").sum()),
                "actual_churn_count": act_cnt,
                "actual_churn_rate": act_rate,
            })
        return out

    # Tenure group bucketing
    def _tenure_bucket(val: float) -> str:
        for grp in config.TENURE_GROUPS:
            if grp["min"] <= val <= grp["max"]:
                return grp["label"]
        return config.TENURE_GROUPS[-1]["label"]

    tenure_groups = scored_df["tenure"].fillna(0.0).map(_tenure_bucket)
    by_tenure = _segment_stats(tenure_groups, [g["label"] for g in config.TENURE_GROUPS])
    by_contract = _segment_stats(
        scored_df["Contract"],
        ["Month-to-month", "One year", "Two year"],
    )
    by_payment = _segment_stats(scored_df["PaymentMethod"])
    by_payment.sort(
        key=lambda x: (x["actual_churn_rate"] if x["actual_churn_rate"] is not None else x["avg_probability"]),
        reverse=True,
    )

    # Generate 4 plain-language insights calculated directly from the loaded data
    insights: list[dict[str, Any]] = []

    # 1. Contract insight
    mtm = next((x for x in by_contract if x["label"] == "Month-to-month"), None)
    two_yr = next((x for x in by_contract if x["label"] == "Two year"), None)
    if mtm and two_yr:
        metric_a = mtm["actual_churn_rate"] if has_actual and mtm["actual_churn_rate"] is not None else mtm["avg_probability"]
        metric_b = two_yr["actual_churn_rate"] if has_actual and two_yr["actual_churn_rate"] is not None else two_yr["avg_probability"]
        ratio_txt = f"{metric_a / metric_b:.1f}x" if metric_b > 0.001 else "much higher"
        label_word = "left" if has_actual else "average risk is"
        insights.append({
            "id": "contract-gap",
            "title": "Month-to-month plans carry the steepest risk",
            "description": (
                f"{mtm['total']:,} customers are on month-to-month contracts, where "
                f"{metric_a * 100:.1f}% {label_word} — about {ratio_txt} the rate of two-year plans ({metric_b * 100:.1f}%)."
            ),
            "metric_value": f"{metric_a * 100:.1f}%",
            "filter_hint": {"Contract": "Month-to-month"},
        })

    # 2. First-year tenure insight
    early = next((x for x in by_tenure if x["label"] == "0-12 mo"), None)
    if early:
        metric_e = early["actual_churn_rate"] if has_actual and early["actual_churn_rate"] is not None else early["avg_probability"]
        word = "actual churn" if has_actual else "average risk"
        insights.append({
            "id": "first-year-tenure",
            "title": "The first 12 months are critical",
            "description": (
                f"Customers in their first year ({early['total']:,} people) show {metric_e * 100:.1f}% {word}, "
                f"with {early['high_risk_count']:,} currently flagged as high risk."
            ),
            "metric_value": f"{early['high_risk_count']:,} high risk",
            "filter_hint": {"tenureGroup": "0-12 mo"},
        })

    # 3. Payment method insight
    if by_payment:
        top_pay = by_payment[0]
        metric_p = top_pay["actual_churn_rate"] if has_actual and top_pay["actual_churn_rate"] is not None else top_pay["avg_probability"]
        word = "left" if has_actual else "predicted risk"
        insights.append({
            "id": "payment-method",
            "title": f"{top_pay['label']} stands out",
            "description": (
                f"Among payment methods, {top_pay['label']} ({top_pay['total']:,} customers) has the highest "
                f"rate at {metric_p * 100:.1f}% {word}."
            ),
            "metric_value": f"{metric_p * 100:.1f}%",
            "filter_hint": {"PaymentMethod": top_pay["label"]},
        })

    # 4. Revenue concentration in High Risk
    high_rev = float(rev_at_risk_arr[(scored_df["risk_level"] == "High").to_numpy()].sum())
    total_rev_risk = float(rev_at_risk_arr.sum())
    share_pct = (high_rev / total_rev_risk * 100) if total_rev_risk > 0 else 0.0
    insights.append({
        "id": "high-risk-revenue",
        "title": "High-risk revenue concentrates in a focused group",
        "description": (
            f"{high_count:,} high-risk customers ({high_count / n * 100 if n else 0:.1f}% of accounts) "
            f"represent ${high_rev:,.0f} of the ${total_rev_risk:,.0f} monthly revenue at risk ({share_pct:.1f}%)."
        ),
        "metric_value": f"${high_rev:,.0f}/mo",
        "filter_hint": {"risk": "High"},
    })

    return {
        "total_customers": n,
        "has_actual_churn": has_actual,
        "actual_churn_count": actual_churn_count,
        "actual_churn_rate": actual_churn_rate,
        "predicted_churn_count": pred_count,
        "predicted_churn_rate": round(pred_count / n, 4) if n else 0.0,
        "avg_predicted_probability": round(float(probs.mean()), 4) if n else 0.0,
        "high_risk_count": high_count,
        "medium_risk_count": medium_count,
        "low_risk_count": low_count,
        "total_monthly_revenue": round(float(monthly.sum()), 2),
        "monthly_revenue_at_risk": round(total_rev_risk, 2),
        "classification_threshold": round(float(classification_threshold), 4),
        "is_synthetic": is_synthetic,
        "source_name": source_name,
        "has_dates": False,
        "risk_breakdown": risk_breakdown,
        "by_tenure": by_tenure,
        "by_contract": by_contract,
        "by_payment_method": by_payment,
        "insights": insights[:4],
    }
