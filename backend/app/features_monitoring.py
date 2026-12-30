"""Monitoring, survival timing, fairness auditing, and smart CSV column mapping:
- #6 Churn Timing Curves (lifelines Kaplan-Meier)
- #9 Data Drift Monitor (Population Stability Index vs training data)
- #10 Fairness Check (Fairlearn MetricFrame by gender and senior status)
- #12 Smart Column Mapper (difflib suggested matches; blocks missing/duplicate mappings)
"""

from __future__ import annotations

import difflib
from typing import Any

import numpy as np
import pandas as pd

from . import config


# --- #6 CHURN TIMING CURVES (Kaplan-Meier) ---
def compute_churn_timing_curves(df: pd.DataFrame) -> dict[str, Any]:
    """Fit Kaplan-Meier survival curves by Contract and PaymentMethod using lifelines."""
    from lifelines import KaplanMeierFitter

    durations = pd.to_numeric(df["tenure"], errors="coerce").fillna(0.0).to_numpy(dtype=float)
    events = (df[config.TARGET_COL].astype(str).str.strip().str.lower().isin({"yes", "1", "true"})).astype(int).to_numpy()
    max_t = int(min(72, max(12, int(durations.max()))))
    timeline = list(range(0, max_t + 1, 3))

    def _fit_groups(col: str, order: list[str] | None = None) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
        vals = order or sorted(df[col].dropna().astype(str).unique().tolist())
        kmf = KaplanMeierFitter()
        summaries: list[dict[str, Any]] = []
        series_map: dict[str, list[float]] = {}

        for grp in vals:
            mask = df[col].astype(str).to_numpy() == grp
            if int(mask.sum()) < 5:
                continue
            kmf.fit(durations[mask], event_observed=events[mask], label=grp)
            med = float(kmf.median_survival_time_)
            med_out = None if np.isinf(med) or np.isnan(med) else round(med, 1)
            ret_12 = float(kmf.predict(12))
            ret_24 = float(kmf.predict(24))
            summaries.append({
                "group": grp,
                "count": int(mask.sum()),
                "churned": int(events[mask].sum()),
                "retention_12m_pct": round(ret_12 * 100, 1),
                "retention_24m_pct": round(ret_24 * 100, 1),
                "median_months": med_out,
            })
            series_map[grp] = [round(float(kmf.predict(t)) * 100, 1) for t in timeline]

        curve_rows = []
        for idx, t in enumerate(timeline):
            row: dict[str, Any] = {"month": t}
            for grp, vals_list in series_map.items():
                row[grp] = vals_list[idx]
            curve_rows.append(row)
        return summaries, curve_rows

    contract_summary, contract_curve = _fit_groups("Contract", ["Month-to-month", "One year", "Two year"])
    payment_summary, payment_curve = _fit_groups("PaymentMethod")

    return {
        "by_contract": {"summary": contract_summary, "curves": contract_curve},
        "by_payment_method": {"summary": payment_summary, "curves": payment_curve},
        "timeline_months": timeline,
        "limitation": (
            "Snapshot-data limitation: these curves use recorded tenure and churn status from a single point in time — "
            "there are no calendar dates, so they cannot track historical seasonality or cohort changes over time."
        ),
    }


# --- #9 DATA DRIFT MONITOR (PSI) ---
def build_drift_baseline(X_train_df: pd.DataFrame) -> dict[str, Any]:
    """Capture training distributions (quantile edges + category shares) for PSI calculation."""
    numeric_bins: dict[str, list[float]] = {}
    numeric_expected: dict[str, list[float]] = {}
    for col in config.NUMERIC_FEATURES:
        vals = X_train_df[col].dropna().to_numpy(dtype=float)
        edges = np.unique(np.percentile(vals, np.linspace(0, 100, 11)))
        if len(edges) < 3:
            edges = np.array([float(vals.min()), float(vals.max())])
        edges[0] = -np.inf
        edges[-1] = np.inf
        counts, _ = np.histogram(vals, bins=edges)
        props = (counts + 1e-6) / (counts.sum() + 1e-6 * len(counts))
        numeric_bins[col] = [float(e) if np.isfinite(e) else ("-inf" if e < 0 else "inf") for e in edges]  # type: ignore[misc]
        numeric_expected[col] = [float(p) for p in props]

    cat_expected: dict[str, dict[str, float]] = {}
    for col in config.CATEGORICAL_FEATURES:
        vc = X_train_df[col].dropna().astype(str).value_counts(normalize=True)
        cat_expected[col] = {str(k): float(v) for k, v in vc.items()}

    return {
        "train_rows": int(len(X_train_df)),
        "numeric_bins": numeric_bins,
        "numeric_expected": numeric_expected,
        "cat_expected": cat_expected,
    }


def compute_data_drift(
    new_df: pd.DataFrame,
    drift_baseline: dict[str, Any],
    min_rows: int = 50,
) -> dict[str, Any]:
    """Compute Population Stability Index (PSI) per column against training baseline."""
    n = int(len(new_df))
    insufficient = n < min_rows
    eps = 1e-6

    def _status(psi: float) -> str:
        if psi >= 0.25:
            return "changed"
        if psi >= 0.10:
            return "watch"
        return "stable"

    results: list[dict[str, Any]] = []

    for col in config.NUMERIC_FEATURES:
        if col not in new_df.columns:
            continue
        vals = pd.to_numeric(new_df[col], errors="coerce").dropna().to_numpy(dtype=float)
        if len(vals) == 0:
            continue
        raw_edges = drift_baseline["numeric_bins"][col]
        edges = np.array([-np.inf if e == "-inf" else (np.inf if e == "inf" else float(e)) for e in raw_edges])
        exp = np.array(drift_baseline["numeric_expected"][col], dtype=float)
        counts, _ = np.histogram(vals, bins=edges)
        act = (counts + eps) / (counts.sum() + eps * len(counts))
        psi = float(np.sum((act - exp) * np.log(act / exp)))
        results.append({
            "column": col,
            "label": config.FEATURE_LABELS.get(col, col),
            "type": "numeric",
            "psi": round(max(0.0, psi), 4),
            "status": _status(max(0.0, psi)),
        })

    for col in config.CATEGORICAL_FEATURES:
        if col not in new_df.columns:
            continue
        s = new_df[col].dropna().astype(str)
        if len(s) == 0:
            continue
        exp_map = drift_baseline["cat_expected"][col]
        act_vc = s.value_counts(normalize=True).to_dict()
        all_keys = sorted(set(exp_map.keys()) | set(act_vc.keys()))
        exp_arr = np.array([float(exp_map.get(k, 0.0)) + eps for k in all_keys])
        act_arr = np.array([float(act_vc.get(k, 0.0)) + eps for k in all_keys])
        exp_arr /= exp_arr.sum()
        act_arr /= act_arr.sum()
        psi = float(np.sum((act_arr - exp_arr) * np.log(act_arr / exp_arr)))
        results.append({
            "column": col,
            "label": config.FEATURE_LABELS.get(col, col),
            "type": "categorical",
            "psi": round(max(0.0, psi), 4),
            "status": _status(max(0.0, psi)),
        })

    results.sort(key=lambda r: r["psi"], reverse=True)
    changed_count = sum(1 for r in results if r["status"] == "changed")
    watch_count = sum(1 for r in results if r["status"] == "watch")
    stable_count = sum(1 for r in results if r["status"] == "stable")

    return {
        "rows_checked": n,
        "min_rows_required": min_rows,
        "insufficient_rows": bool(insufficient),
        "changed_count": changed_count,
        "watch_count": watch_count,
        "stable_count": stable_count,
        "overall_status": (
            "insufficient_data" if insufficient
            else ("changed" if changed_count > 0 else ("watch" if watch_count > 0 else "stable"))
        ),
        "thresholds": {"stable": "< 0.10", "watch": "0.10 to 0.24", "changed": "0.25+"},
        "columns": results,
        "note": (
            f"Only {n} rows provided (minimum recommended: {min_rows}). Small files can show misleading drift scores."
            if insufficient
            else "PSI compares the distribution of new data against training data. High drift (0.25+) suggests checking data quality or retraining."
        ),
    }


# --- #10 FAIRNESS CHECK (Fairlearn MetricFrame) ---
def compute_fairness_audit(
    X_test_df: pd.DataFrame,
    y_test: np.ndarray,
    y_pred: np.ndarray,
) -> dict[str, Any]:
    """Compare recall, false alarm rate (FPR), and precision across gender and senior status."""
    from fairlearn.metrics import MetricFrame, false_positive_rate, selection_rate
    from sklearn.metrics import precision_score, recall_score

    def _safe_prec(yt, yp):
        return precision_score(yt, yp, zero_division=0)

    def _safe_rec(yt, yp):
        return recall_score(yt, yp, zero_division=0)

    metrics = {
        "recall": _safe_rec,
        "false_alarm_rate": false_positive_rate,
        "precision": _safe_prec,
        "flagged_rate": selection_rate,
    }

    audits: dict[str, Any] = {}
    for col, title in [("gender", "Gender"), ("SeniorCitizen", "Senior Citizen Status")]:
        sf = X_test_df[col].astype(str)
        mf = MetricFrame(metrics=metrics, y_true=y_test, y_pred=y_pred, sensitive_features=sf)
        by_group = []
        for grp_name, row in mf.by_group.iterrows():
            cnt = int((sf == str(grp_name)).sum())
            by_group.append({
                "group": str(grp_name),
                "size": cnt,
                "recall_pct": round(float(row["recall"]) * 100, 1),
                "false_alarm_pct": round(float(row["false_alarm_rate"]) * 100, 1),
                "precision_pct": round(float(row["precision"]) * 100, 1),
                "flagged_pct": round(float(row["flagged_rate"]) * 100, 1),
            })
        diffs = mf.difference(method="between_groups")
        audits[col] = {
            "title": title,
            "groups": by_group,
            "recall_gap_pts": round(float(diffs["recall"]) * 100, 1),
            "false_alarm_gap_pts": round(float(diffs["false_alarm_rate"]) * 100, 1),
            "precision_gap_pts": round(float(diffs["precision"]) * 100, 1),
        }

    return {
        "audits": audits,
        "note": (
            "These numbers highlight where error rates differ across groups on the held-out test set. "
            "Small gaps do NOT prove a model is 'fair' — fairness depends on context, real-world impact, and human review."
        ),
    }


# --- #12 SMART COLUMN MAPPER ---
COMMON_ALIASES: dict[str, list[str]] = {
    "customerID": ["customer_id", "cust_id", "client_id", "account_id", "id", "user_id"],
    "gender": ["sex", "customer_gender"],
    "SeniorCitizen": ["senior", "is_senior", "senior_citizen", "elderly"],
    "Partner": ["has_partner", "married", "spouse"],
    "Dependents": ["has_dependents", "children", "family_dependents"],
    "tenure": ["tenure_months", "months_active", "months", "age_months", "account_age"],
    "PhoneService": ["phone", "has_phone", "phone_service"],
    "MultipleLines": ["multi_line", "multiple_lines", "extra_lines"],
    "InternetService": ["internet", "internet_type", "broadband", "internet_service"],
    "OnlineSecurity": ["security", "online_security"],
    "OnlineBackup": ["backup", "cloud_backup", "online_backup"],
    "DeviceProtection": ["device_protection", "insurance", "protection"],
    "TechSupport": ["support", "tech_support", "technical_support"],
    "StreamingTV": ["tv", "streaming_tv", "live_tv"],
    "StreamingMovies": ["movies", "streaming_movies", "vod"],
    "Contract": ["contract_type", "plan_term", "billing_term", "plan"],
    "PaperlessBilling": ["paperless", "ebill", "e_billing", "paperless_billing"],
    "PaymentMethod": ["payment", "pay_method", "payment_type", "payment_method"],
    "MonthlyCharges": ["monthly_charge", "monthly_bill", "mrr", "monthly_fee", "monthly_price", "monthly_charges"],
    "TotalCharges": ["total_charge", "total_billed", "lifetime_value", "total_spend", "total_charges"],
    "Churn": ["churned", "left", "attrition", "exited", "canceled", "cancelled", "target"],
}


def suggest_column_mapping(df: pd.DataFrame) -> dict[str, Any]:
    """Use difflib + aliases to suggest mappings from arbitrary CSV columns & category values."""
    source_cols = [str(c).strip() for c in df.columns]
    source_norm = {c.lower().replace(" ", "").replace("_", "").replace("-", ""): c for c in source_cols}

    target_cols = [config.ID_COL] + config.FEATURE_COLUMNS + [config.TARGET_COL]
    suggested_cols: dict[str, str | None] = {}
    used_sources: set[str] = set()

    for target in target_cols:
        t_norm = target.lower().replace(" ", "").replace("_", "")
        match: str | None = None
        if t_norm in source_norm and source_norm[t_norm] not in used_sources:
            match = source_norm[t_norm]
        else:
            for alias in COMMON_ALIASES.get(target, []):
                a_norm = alias.lower().replace(" ", "").replace("_", "").replace("-", "")
                if a_norm in source_norm and source_norm[a_norm] not in used_sources:
                    match = source_norm[a_norm]
                    break
        if match is None:
            close = difflib.get_close_matches(
                target.lower(),
                [c.lower() for c in source_cols if c not in used_sources],
                n=1,
                cutoff=0.58,
            )
            if close:
                match = next((c for c in source_cols if c.lower() == close[0] and c not in used_sources), None)

        suggested_cols[target] = match
        if match is not None:
            used_sources.add(match)

    # Suggest category value mappings for mapped categorical columns with unrecognized values
    value_suggestions: dict[str, dict[str, str]] = {}
    for feat in config.CATEGORICAL_FEATURES:
        src = suggested_cols.get(feat)
        if not src or src not in df.columns:
            continue
        allowed = config.ALLOWED_CATEGORIES[feat]
        allowed_lower = {a.lower(): a for a in allowed}
        unique_vals = sorted(set(str(v).strip() for v in df[src].dropna().unique().tolist()))
        feat_map: dict[str, str] = {}
        for v in unique_vals:
            if v in allowed:
                continue
            if feat == "SeniorCitizen" and v.lower() in {"1", "1.0", "true", "y", "yes"}:
                feat_map[v] = "Yes"
                continue
            if feat == "SeniorCitizen" and v.lower() in {"0", "0.0", "false", "n", "no"}:
                feat_map[v] = "No"
                continue
            if v.lower() in allowed_lower:
                feat_map[v] = allowed_lower[v.lower()]
                continue
            close_v = difflib.get_close_matches(v.lower(), list(allowed_lower.keys()), n=1, cutoff=0.45)
            feat_map[v] = allowed_lower[close_v[0]] if close_v else allowed[0]
        if feat_map:
            value_suggestions[feat] = feat_map

    return {
        "source_columns": source_cols,
        "required_targets": config.FEATURE_COLUMNS,
        "optional_targets": [config.ID_COL, config.TARGET_COL],
        "suggested_column_map": suggested_cols,
        "suggested_value_map": value_suggestions,
        "row_count": int(len(df)),
        "preview": df.head(5).fillna("").astype(str).to_dict(orient="records"),
    }


def apply_column_and_value_mapping(
    df: pd.DataFrame,
    column_map: dict[str, str],
    value_map: dict[str, dict[str, str]] | None = None,
) -> pd.DataFrame:
    """Validate and apply user-confirmed column & category mappings. Blocks missing or duplicate mappings."""
    # Check duplicate source columns mapped to different targets
    cleaned_map: dict[str, str] = {
        target: src.strip()
        for target, src in column_map.items()
        if src and str(src).strip()
    }
    seen_sources: dict[str, str] = {}
    duplicates: list[str] = []
    for target, src in cleaned_map.items():
        if src in seen_sources:
            duplicates.append(f"'{src}' is mapped to both '{seen_sources[src]}' and '{target}'")
        seen_sources[src] = target
    if duplicates:
        raise ValueError(f"Duplicate column mapping detected: {'; '.join(duplicates)}.")

    # Check required features present
    missing_targets = [req for req in config.FEATURE_COLUMNS if req not in cleaned_map]
    if missing_targets:
        raise ValueError(f"Missing required column mapping(s): {', '.join(missing_targets)}.")

    # Check mapped source columns exist
    missing_sources = [src for src in cleaned_map.values() if src not in df.columns]
    if missing_sources:
        raise ValueError(f"Mapped source column(s) not found in CSV: {', '.join(missing_sources)}.")

    rename_dict = {src: target for target, src in cleaned_map.items()}
    mapped_df = df[list(cleaned_map.values())].rename(columns=rename_dict).copy()

    # Apply category value mappings
    if value_map:
        for feat, vmap in value_map.items():
            if feat in mapped_df.columns and vmap:
                mapped_df[feat] = mapped_df[feat].map(
                    lambda x, _m=vmap: _m.get(str(x).strip(), x) if pd.notna(x) else x
                )

    return mapped_df
