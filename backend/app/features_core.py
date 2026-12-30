"""Advanced single-customer intelligence:
- #5 Similar-Customer Evidence (NearestNeighbors on training data)
- #7 Score Confidence Range (100 bootstrap LogisticRegression models)
- #8 Unfamiliar Customer Warning (OOD distance, unknown categories, numeric percentiles)
- #2 Smallest-Change Finder (1, 2, then 3 valid actionable changes with editable price rules)
"""

from __future__ import annotations

import itertools
from typing import Any

import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.neighbors import NearestNeighbors
from sklearn.pipeline import Pipeline

from . import config
from .data import validate_customer_combinations

# Immutable fields that #2 Smallest-Change Finder MUST NEVER modify
IMMUTABLE_FEATURES = {
    "gender",
    "SeniorCitizen",
    "Partner",
    "Dependents",
    "tenure",
    "TotalCharges",
    "PhoneService",
}

# Actionable fields and their candidate values
DEFAULT_PRICE_DELTAS: dict[str, dict[str, float]] = {
    "OnlineSecurity": {"Yes": 5.0, "No": -5.0},
    "OnlineBackup": {"Yes": 5.0, "No": -5.0},
    "DeviceProtection": {"Yes": 5.0, "No": -5.0},
    "TechSupport": {"Yes": 5.0, "No": -5.0},
    "StreamingTV": {"Yes": 10.0, "No": -10.0},
    "StreamingMovies": {"Yes": 10.0, "No": -10.0},
    "MultipleLines": {"Yes": 5.0, "No": -5.0},
    "InternetService": {"DSL": -15.0, "Fiber optic": 15.0},
    "Contract": {"Month-to-month": 0.0, "One year": -3.0, "Two year": -6.0},
    "PaymentMethod": {
        "Electronic check": 0.0,
        "Mailed check": 0.0,
        "Bank transfer (automatic)": -2.0,
        "Credit card (automatic)": -2.0,
    },
    "PaperlessBilling": {"Yes": -1.0, "No": 1.0},
}

ACTIONABLE_CANDIDATES: dict[str, list[str]] = {
    "Contract": ["One year", "Two year"],
    "PaymentMethod": ["Bank transfer (automatic)", "Credit card (automatic)"],
    "TechSupport": ["Yes"],
    "OnlineSecurity": ["Yes"],
    "OnlineBackup": ["Yes"],
    "DeviceProtection": ["Yes"],
    "PaperlessBilling": ["No"],
    "InternetService": ["DSL"],
    "StreamingTV": ["No"],
    "StreamingMovies": ["No"],
    "MultipleLines": ["No"],
}


def risk_rank(level: str) -> int:
    return {"Low": 0, "Medium": 1, "High": 2}.get(level, 2)


def fit_bootstrap_ensemble(
    X_train_trans: np.ndarray,
    y_train: np.ndarray,
    best_C: float,
    n_models: int = 100,
    seed: int = config.RANDOM_SEED,
) -> dict[str, np.ndarray]:
    """Fit 100 bootstrap Logistic Regression models on resampled training data."""
    rng = np.random.default_rng(seed)
    n_rows, n_cols = X_train_trans.shape
    coefs = np.zeros((n_models, n_cols), dtype=np.float32)
    intercepts = np.zeros(n_models, dtype=np.float32)

    for i in range(n_models):
        idx = rng.integers(0, n_rows, size=n_rows)
        clf = LogisticRegression(C=best_C, max_iter=500, random_state=seed + i)
        clf.fit(X_train_trans[idx], y_train[idx])
        coefs[i] = clf.coef_[0].astype(np.float32)
        intercepts[i] = np.float32(clf.intercept_[0])

    return {"coefs": coefs, "intercepts": intercepts}


def compute_confidence_range(
    X_one_trans: np.ndarray,
    bootstrap_ensemble: dict[str, np.ndarray],
    point_prob: float,
) -> dict[str, Any]:
    """Return 5th–95th percentile prediction range across 100 bootstrap models."""
    coefs = bootstrap_ensemble["coefs"]
    intercepts = bootstrap_ensemble["intercepts"]
    logits = coefs @ X_one_trans[0] + intercepts
    probs = 1.0 / (1.0 + np.exp(-np.clip(logits, -30, 30)))

    p05 = float(np.percentile(probs, 5))
    p95 = float(np.percentile(probs, 95))
    low_level = config.get_risk_level(p05)
    high_level = config.get_risk_level(p95)
    point_level = config.get_risk_level(point_prob)

    crosses_boundary = low_level != high_level
    crossed_boundaries: list[str] = []
    if p05 < config.RISK_LOW_MAX <= p95:
        crossed_boundaries.append("Low/Medium (30%)")
    if p05 < config.RISK_MEDIUM_MAX <= p95:
        crossed_boundaries.append("Medium/High (60%)")

    return {
        "n_models": int(len(intercepts)),
        "point_probability_pct": round(point_prob * 100, 1),
        "low_pct": round(p05 * 100, 1),
        "high_pct": round(p95 * 100, 1),
        "width_pts": round((p95 - p05) * 100, 1),
        "low_risk_level": low_level,
        "high_risk_level": high_level,
        "point_risk_level": point_level,
        "is_borderline": bool(crosses_boundary),
        "crossed_boundaries": crossed_boundaries,
        "explanation": (
            f"Across {len(intercepts)} resampled models, this customer's risk stays between "
            f"{p05 * 100:.1f}% and {p95 * 100:.1f}% (90% range). "
            + (
                f"Marked borderline because the range crosses {', '.join(crossed_boundaries)}."
                if crosses_boundary
                else "Stable: the entire range stays inside one risk band."
            )
        ),
    }


def fit_neighbor_and_ood_index(
    X_train_df: pd.DataFrame,
    X_train_trans: np.ndarray,
    y_train: np.ndarray,
    train_ids: list[str],
    n_neighbors: int = 12,
) -> dict[str, Any]:
    """Fit NearestNeighbors index on training data and compute OOD thresholds."""
    nn = NearestNeighbors(n_neighbors=n_neighbors, metric="euclidean")
    nn.fit(X_train_trans)

    # Distance to 5th nearest neighbor on training set (skip index 0 = self)
    dists, _ = nn.kneighbors(X_train_trans, n_neighbors=6)
    kth_dists = dists[:, 5]
    p95_dist = float(np.percentile(kth_dists, 95))
    p99_dist = float(np.percentile(kth_dists, 99))

    numeric_bounds: dict[str, dict[str, float]] = {}
    for col in config.NUMERIC_FEATURES:
        vals = X_train_df[col].dropna().to_numpy(dtype=float)
        numeric_bounds[col] = {
            "p01": float(np.percentile(vals, 1)),
            "p99": float(np.percentile(vals, 99)),
            "min": float(vals.min()),
            "max": float(vals.max()),
        }

    # Keep a compact copy of training rows for #5 display
    display_cols = ["tenure", "MonthlyCharges", "TotalCharges", "Contract", "InternetService", "PaymentMethod", "TechSupport", "OnlineSecurity"]
    ref_records = X_train_df[display_cols].reset_index(drop=True).to_dict(orient="records")

    return {
        "nn": nn,
        "train_ids": train_ids,
        "train_y": y_train.astype(int).tolist(),
        "train_records": ref_records,
        "dist_p95": p95_dist,
        "dist_p99": p99_dist,
        "numeric_bounds": numeric_bounds,
    }


def find_similar_customers(
    X_one_trans: np.ndarray,
    neighbor_bundle: dict[str, Any],
    exclude_customer_id: str | None = None,
    k: int = 5,
) -> dict[str, Any]:
    """Return k closest past training customers and how many left (excluding self)."""
    nn: NearestNeighbors = neighbor_bundle["nn"]
    dists, indices = nn.kneighbors(X_one_trans, n_neighbors=min(k + 5, len(neighbor_bundle["train_ids"])))
    train_ids = neighbor_bundle["train_ids"]
    train_y = neighbor_bundle["train_y"]
    records = neighbor_bundle["train_records"]

    neighbors: list[dict[str, Any]] = []
    for dist, idx in zip(dists[0], indices[0]):
        cid = train_ids[int(idx)]
        if exclude_customer_id and cid == exclude_customer_id:
            continue
        rec = records[int(idx)]
        left = int(train_y[int(idx)]) == 1
        neighbors.append({
            "customerID": cid,
            "distance": round(float(dist), 3),
            "similarity_score": round(float(1.0 / (1.0 + float(dist))), 3),
            "churned": left,
            "tenure": float(rec["tenure"]),
            "MonthlyCharges": round(float(rec["MonthlyCharges"]), 2),
            "Contract": str(rec["Contract"]),
            "InternetService": str(rec["InternetService"]),
            "PaymentMethod": str(rec["PaymentMethod"]),
        })
        if len(neighbors) >= k:
            break

    churned_count = sum(1 for n in neighbors if n["churned"])
    n_found = len(neighbors)
    mean_dist = float(np.mean([n["distance"] for n in neighbors])) if neighbors else 0.0

    return {
        "k": n_found,
        "churned_count": churned_count,
        "stayed_count": n_found - churned_count,
        "churn_share_pct": round((churned_count / n_found * 100) if n_found else 0.0, 1),
        "avg_distance": round(mean_dist, 3),
        "neighbors": neighbors,
        "summary": (
            f"Of the {n_found} most similar past customers in the training set, "
            f"{churned_count} left ({(churned_count / n_found * 100) if n_found else 0:.0f}%) and "
            f"{n_found - churned_count} stayed."
        ),
    }


def check_unfamiliar_customer(
    record: dict[str, Any],
    avg_neighbor_distance: float,
    neighbor_bundle: dict[str, Any],
    unknown_categories: list[str],
) -> dict[str, Any]:
    """Flag customers who look substantially unlike the training data."""
    reasons: list[str] = []
    p95 = float(neighbor_bundle["dist_p95"])
    p99 = float(neighbor_bundle["dist_p99"])

    distance_flag = False
    if avg_neighbor_distance > p99:
        distance_flag = True
        reasons.append(
            f"Overall profile distance ({avg_neighbor_distance:.2f}) exceeds 99% of training customers (limit {p99:.2f})."
        )
    elif avg_neighbor_distance > p95:
        distance_flag = True
        reasons.append(
            f"Overall profile distance ({avg_neighbor_distance:.2f}) is higher than 95% of training customers (limit {p95:.2f})."
        )

    if unknown_categories:
        reasons.append(
            f"Contains unfamiliar category value(s): {', '.join(unknown_categories)}."
        )

    unusual_numbers: list[str] = []
    for col, bounds in neighbor_bundle["numeric_bounds"].items():
        val = record.get(col)
        if val is None:
            continue
        fval = float(val)
        if fval < bounds["min"] or fval > bounds["max"]:
            unusual_numbers.append(
                f"{config.FEATURE_LABELS.get(col, col)} ({fval:g}) is outside training range ({bounds['min']:g}–{bounds['max']:g})."
            )
        elif fval < bounds["p01"] or fval > bounds["p99"]:
            unusual_numbers.append(
                f"{config.FEATURE_LABELS.get(col, col)} ({fval:g}) is in the extreme 1% tail of training data ({bounds['p01']:g}–{bounds['p99']:g})."
            )
    reasons.extend(unusual_numbers)

    is_unfamiliar = len(reasons) > 0
    severity = "high" if (avg_neighbor_distance > p99 or unknown_categories) else ("watch" if is_unfamiliar else "normal")

    return {
        "is_unfamiliar": bool(is_unfamiliar),
        "severity": severity,
        "neighbor_distance": round(avg_neighbor_distance, 3),
        "distance_limit_p95": round(p95, 3),
        "distance_limit_p99": round(p99, 3),
        "unknown_categories_count": len(unknown_categories),
        "unusual_numbers": unusual_numbers,
        "reasons": reasons,
        "summary": (
            "Treat this score with extra caution — this customer looks unusual compared to the training data."
            if is_unfamiliar
            else "Looks familiar: this profile sits comfortably within normal training data patterns."
        ),
    }


def apply_price_delta(
    base_record: dict[str, Any],
    changes: list[tuple[str, str]],
    price_deltas: dict[str, dict[str, float]],
) -> float:
    """Compute adjusted MonthlyCharges based on editable price rules."""
    monthly = float(base_record.get("MonthlyCharges", 0.0))
    for feat, new_val in changes:
        feat_rules = price_deltas.get(feat, {})
        monthly += float(feat_rules.get(new_val, 0.0))
    return round(max(18.0, monthly), 2)


def find_smallest_change(
    record: dict[str, Any],
    pipeline: Pipeline,
    price_deltas: dict[str, dict[str, float]] | None = None,
    max_changes: int = 3,
) -> dict[str, Any]:
    """Find the fewest valid changes (1, 2, then 3) to actionable fields that lower the risk level.

    Never modifies immutable demographics or account history.
    """
    rules = DEFAULT_PRICE_DELTAS if price_deltas is None else price_deltas
    base_df = pd.DataFrame([record])[config.FEATURE_COLUMNS]
    base_prob = float(pipeline.predict_proba(base_df)[0, 1])
    base_level = config.get_risk_level(base_prob)
    base_rank = risk_rank(base_level)

    if base_level == "Low":
        return {
            "found": True,
            "already_low": True,
            "original_probability_pct": round(base_prob * 100, 1),
            "original_risk_level": base_level,
            "new_probability_pct": round(base_prob * 100, 1),
            "new_risk_level": base_level,
            "probability_drop_pts": 0.0,
            "changes": [],
            "estimated_monthly_bill": round(float(record.get("MonthlyCharges", 0.0)), 2),
            "message": "This customer is already in the Low risk band (< 30%). No change is needed to lower the risk level.",
            "immutable_fields": sorted(IMMUTABLE_FEATURES),
            "price_rules_used": rules,
        }

    # Build valid single-feature candidate moves
    single_moves: list[tuple[str, str]] = []
    for feat, targets in ACTIONABLE_CANDIDATES.items():
        if feat in IMMUTABLE_FEATURES:
            continue
        current = str(record.get(feat, ""))
        if feat in config.INTERNET_ADDON_COLUMNS and str(record.get("InternetService", "")) == "No":
            continue
        if feat == "MultipleLines" and str(record.get("PhoneService", "")) == "No":
            continue
        for tgt in targets:
            if tgt != current:
                single_moves.append((feat, tgt))

    # Search k = 1, 2, then 3 changes (stop at smallest k that achieves a lower risk band)
    best_solution: dict[str, Any] | None = None
    max_k = min(3, max(1, max_changes))

    for k in range(1, max_k + 1):
        # Generate combinations of distinct features
        by_feat: dict[str, list[str]] = {}
        for f, t in single_moves:
            by_feat.setdefault(f, []).append(t)

        candidate_rows: list[dict[str, Any]] = []
        candidate_meta: list[tuple[list[tuple[str, str]], float]] = []

        for feat_combo in itertools.combinations(by_feat.keys(), k):
            val_lists = [by_feat[f] for f in feat_combo]
            for vals in itertools.product(*val_lists):
                changes = list(zip(feat_combo, vals))
                mod = dict(record)
                for f, v in changes:
                    mod[f] = v
                # Validate service combination
                if validate_customer_combinations(mod):
                    continue
                new_monthly = apply_price_delta(record, changes, rules)
                mod["MonthlyCharges"] = new_monthly
                candidate_rows.append(mod)
                candidate_meta.append((changes, new_monthly))
                # Cap combinations at k=3 for snappy API response
                if len(candidate_rows) >= 600:
                    break
            if len(candidate_rows) >= 600:
                break

        if not candidate_rows:
            continue

        batch_df = pd.DataFrame(candidate_rows)[config.FEATURE_COLUMNS]
        probs = pipeline.predict_proba(batch_df)[:, 1]

        # Prefer solutions that lower risk level with largest probability drop
        for prob, (changes, new_monthly) in zip(probs, candidate_meta):
            new_lvl = config.get_risk_level(float(prob))
            if risk_rank(new_lvl) < base_rank:
                if best_solution is None or float(prob) < best_solution["_prob"]:
                    best_solution = {
                        "_prob": float(prob),
                        "changes": changes,
                        "new_monthly": new_monthly,
                        "new_level": new_lvl,
                    }

        if best_solution is not None:
            break  # Found minimum number of changes!

    if best_solution is None:
        return {
            "found": False,
            "already_low": False,
            "original_probability_pct": round(base_prob * 100, 1),
            "original_risk_level": base_level,
            "new_probability_pct": None,
            "new_risk_level": None,
            "probability_drop_pts": 0.0,
            "changes": [],
            "estimated_monthly_bill": round(float(record.get("MonthlyCharges", 0.0)), 2),
            "message": (
                f"No combination of up to {max_k} valid changes to contract, payment, or services lowered this customer out of {base_level} risk. "
                "Personal outreach or pricing review may be needed."
            ),
            "immutable_fields": sorted(IMMUTABLE_FEATURES),
            "price_rules_used": rules,
        }

    formatted_changes = [
        {
            "feature": f,
            "label": config.FEATURE_LABELS.get(f, f),
            "from_value": str(record.get(f, "")),
            "to_value": str(v),
            "price_delta": round(float(rules.get(f, {}).get(v, 0.0)), 2),
        }
        for f, v in best_solution["changes"]
    ]
    new_p = best_solution["_prob"]
    return {
        "found": True,
        "already_low": False,
        "original_probability_pct": round(base_prob * 100, 1),
        "original_risk_level": base_level,
        "new_probability_pct": round(new_p * 100, 1),
        "new_risk_level": best_solution["new_level"],
        "probability_drop_pts": round((base_prob - new_p) * 100, 1),
        "changes": formatted_changes,
        "estimated_monthly_bill": best_solution["new_monthly"],
        "message": (
            f"Found a {len(formatted_changes)}-change option that moves risk from "
            f"{base_level} ({base_prob * 100:.1f}%) to {best_solution['new_level']} ({new_p * 100:.1f}%). "
            "Treat this as a pattern-based suggestion to test, not a guaranteed outcome."
        ),
        "immutable_fields": sorted(IMMUTABLE_FEATURES),
        "price_rules_used": rules,
    }
