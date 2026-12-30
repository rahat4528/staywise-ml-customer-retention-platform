"""Portfolio & planning features:
- #1 Retention Budget Optimizer
- #3 Campaign Test Lab (randomized split, outcome stats via SciPy, synthetic demo)
- #4 Reason-Based Risk Groups (K-Means on SHAP values, k=2..6 by silhouette score)
- #11 Portfolio Scenario Lab (reuses #2 price rules & valid-combination logic)
"""

from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd
from scipy import stats
from sklearn.cluster import KMeans
from sklearn.metrics import silhouette_score
from sklearn.pipeline import Pipeline

from . import config
from .features_core import DEFAULT_PRICE_DELTAS, IMMUTABLE_FEATURES, apply_price_delta


# --- #1 RETENTION BUDGET OPTIMIZER ---
def optimize_retention_budget(
    scored_df: pd.DataFrame,
    budget: float = 5000.0,
    offer_cost: float = 25.0,
    success_rate: float = 0.25,
    months_kept: float = 6.0,
    min_risk_level: str = "Medium",
) -> dict[str, Any]:
    """Select highest expected net-gain customers within budget.

    net_gain = probability * success_rate * MonthlyCharges * months_kept - offer_cost
    Only positive expected net gains are selected, and total spend NEVER exceeds budget.
    """
    if budget < 0 or offer_cost <= 0 or not (0 < success_rate <= 1) or months_kept <= 0:
        raise ValueError("Invalid budget parameters: offer cost, success rate (0-1], and months kept must be positive.")

    allowed_levels = {
        "All": {"Low", "Medium", "High"},
        "Medium": {"Medium", "High"},
        "High": {"High"},
    }.get(min_risk_level, {"Medium", "High"})

    df = scored_df[scored_df["risk_level"].isin(allowed_levels)].copy()
    if df.empty:
        return {
            "assumptions": {
                "budget": budget,
                "offer_cost": offer_cost,
                "success_rate": success_rate,
                "months_kept": months_kept,
                "min_risk_level": min_risk_level,
            },
            "selected_count": 0,
            "eligible_positive_count": 0,
            "total_spend": 0.0,
            "remaining_budget": round(budget, 2),
            "expected_revenue_saved": 0.0,
            "expected_net_gain": 0.0,
            "roi_ratio": 0.0,
            "selected_customers": [],
            "curve": [],
            "disclaimer": "No offer history exists in this dataset. Success rate and months kept are editable assumptions.",
        }

    probs = df["probability"].to_numpy(dtype=float)
    monthly = df["MonthlyCharges"].fillna(0.0).to_numpy(dtype=float)
    expected_saved = probs * success_rate * monthly * months_kept
    net_gain = expected_saved - offer_cost

    df["expected_saved"] = np.round(expected_saved, 2)
    df["expected_net_gain"] = np.round(net_gain, 2)
    df["offer_cost"] = round(offer_cost, 2)

    positive_df = df[df["expected_net_gain"] > 0].sort_values("expected_net_gain", ascending=False)
    max_affordable = int(math.floor(budget / offer_cost))
    selected_df = positive_df.head(max_affordable).copy()

    total_spend = round(float(len(selected_df) * offer_cost), 2)
    total_saved = round(float(selected_df["expected_saved"].sum()), 2) if not selected_df.empty else 0.0
    total_net = round(float(selected_df["expected_net_gain"].sum()), 2) if not selected_df.empty else 0.0
    roi = round(total_net / total_spend, 2) if total_spend > 0 else 0.0

    # Cumulative curve (up to 40 sampled points)
    curve: list[dict[str, float]] = []
    if not selected_df.empty:
        cum_gain = np.cumsum(selected_df["expected_net_gain"].to_numpy(dtype=float))
        n = len(selected_df)
        idxs = np.unique(np.linspace(0, n - 1, min(40, n), dtype=int))
        for i in idxs:
            curve.append({
                "customers": int(i + 1),
                "spend": round((i + 1) * offer_cost, 2),
                "cumulative_net_gain": round(float(cum_gain[i]), 2),
            })

    cols = [
        config.ID_COL,
        "risk_level",
        "probability_pct",
        "Contract",
        "MonthlyCharges",
        "offer_cost",
        "expected_saved",
        "expected_net_gain",
    ]
    selected_records = selected_df[cols].to_dict(orient="records")

    return {
        "assumptions": {
            "budget": round(budget, 2),
            "offer_cost": round(offer_cost, 2),
            "success_rate": round(success_rate, 4),
            "months_kept": round(months_kept, 1),
            "min_risk_level": min_risk_level,
        },
        "selected_count": int(len(selected_df)),
        "eligible_positive_count": int(len(positive_df)),
        "total_spend": total_spend,
        "remaining_budget": round(max(0.0, budget - total_spend), 2),
        "expected_revenue_saved": total_saved,
        "expected_net_gain": total_net,
        "roi_ratio": roi,
        "selected_customers": selected_records,
        "curve": curve,
        "disclaimer": (
            "This dataset contains no historical offer outcomes. Success rate and months kept are assumptions "
            "— validate them with a small test in the Campaign Test Lab."
        ),
    }


# --- #3 CAMPAIGN TEST LAB ---
def create_balanced_campaign_split(
    scored_df: pd.DataFrame,
    sample_size: int = 400,
    seed: int = config.RANDOM_SEED,
    risk_filter: str = "High",
) -> dict[str, Any]:
    """Create a risk-stratified randomized offer vs control split."""
    allowed = {
        "All": {"Low", "Medium", "High"},
        "Medium+": {"Medium", "High"},
        "High": {"High"},
    }.get(risk_filter, {"High"})

    pool = scored_df[scored_df["risk_level"].isin(allowed)].copy()
    if pool.empty:
        raise ValueError("No customers match the selected risk filter.")

    actual_n = min(sample_size, len(pool))
    rng = np.random.default_rng(seed)

    # Sort by probability and pair adjacent customers into offer / control for balance
    sampled = pool.sample(n=actual_n, random_state=seed).sort_values("probability", ascending=False).reset_index(drop=True)
    groups: list[str] = []
    for i in range(0, len(sampled), 2):
        pair = ["offer", "control"]
        if rng.random() < 0.5:
            pair.reverse()
        groups.extend(pair[: len(sampled) - i])

    sampled["group"] = groups
    sampled["outcome_churned"] = ""  # Blank column for user to fill in after campaign

    offer_df = sampled[sampled["group"] == "offer"]
    ctrl_df = sampled[sampled["group"] == "control"]

    rows = sampled[[config.ID_COL, "risk_level", "probability_pct", "MonthlyCharges", "Contract", "group", "outcome_churned"]].to_dict(orient="records")

    return {
        "total_assigned": int(len(sampled)),
        "offer_count": int(len(offer_df)),
        "control_count": int(len(ctrl_df)),
        "offer_avg_risk_pct": round(float(offer_df["probability_pct"].mean()), 1) if len(offer_df) else 0.0,
        "control_avg_risk_pct": round(float(ctrl_df["probability_pct"].mean()), 1) if len(ctrl_df) else 0.0,
        "risk_balance_diff_pts": round(abs(float(offer_df["probability_pct"].mean() - ctrl_df["probability_pct"].mean())), 2) if len(offer_df) and len(ctrl_df) else 0.0,
        "seed": seed,
        "rows": rows,
        "note": "Export this CSV, run the offer ONLY for the 'offer' group, fill in outcome_churned (Yes/No), then upload it back to analyze results.",
    }


def analyze_campaign_outcomes(df: pd.DataFrame, is_synthetic_demo: bool = False) -> dict[str, Any]:
    """Compare offer vs control churn rates with 95% CI, p-value, and small-sample warning."""
    cols_lower = {c.lower().strip(): c for c in df.columns}
    group_col = cols_lower.get("group") or cols_lower.get("arm") or cols_lower.get("variant")
    outcome_col = (
        cols_lower.get("outcome_churned")
        or cols_lower.get("outcome")
        or cols_lower.get("churn")
    )

    if not group_col or not outcome_col:
        raise ValueError("Uploaded file must include 'group' (offer/control) and 'outcome_churned' (Yes/No or 1/0) columns.")

    def _to_group(v: Any) -> str | None:
        s = str(v).strip().lower()
        if s in {"offer", "treatment", "test", "a"}:
            return "offer"
        if s in {"control", "no_offer", "no offer", "holdout", "b"}:
            return "control"
        return None

    def _to_outcome(v: Any) -> int | None:
        s = str(v).strip().lower()
        if s in {"1", "1.0", "yes", "true", "y", "churned", "left"}:
            return 1
        if s in {"0", "0.0", "no", "false", "n", "stayed", "retained"}:
            return 0
        return None

    g_vals = df[group_col].map(_to_group)
    o_vals = df[outcome_col].map(_to_outcome)
    clean = pd.DataFrame({"group": g_vals, "churn": o_vals}).dropna()

    offer = clean[clean["group"] == "offer"]["churn"]
    ctrl = clean[clean["group"] == "control"]["churn"]

    n1, n2 = int(len(offer)), int(len(ctrl))
    if n1 == 0 or n2 == 0:
        raise ValueError("Need at least 1 valid row with outcome in both 'offer' and 'control' groups.")

    k1, k2 = int(offer.sum()), int(ctrl.sum())
    p1, p2 = k1 / n1, k2 / n2
    diff = p1 - p2  # negative means offer lowered churn

    # 95% CI for difference in proportions (Wald with continuity clip)
    se = math.sqrt((p1 * (1 - p1) / n1) + (p2 * (1 - p2) / n2))
    ci_low = diff - 1.96 * se
    ci_high = diff + 1.96 * se

    # Two-sided Fisher exact test (exact & safe even for small samples!)
    _, p_value = stats.fisher_exact([[k1, n1 - k1], [k2, n2 - k2]], alternative="two-sided")

    small_sample = n1 < 30 or n2 < 30
    significant = float(p_value) < 0.05

    if significant and diff < 0:
        verdict = f"Offer group had a {abs(diff) * 100:.1f} point lower churn rate (statistically distinguishable, p = {p_value:.4f})."
    elif significant and diff > 0:
        verdict = f"Offer group actually churned {abs(diff) * 100:.1f} points MORE (p = {p_value:.4f}). Stop and investigate."
    else:
        verdict = f"Difference of {diff * 100:+.1f} points is not statistically clear yet (p = {p_value:.4f})."

    return {
        "is_synthetic_demo": is_synthetic_demo,
        "offer": {"n": n1, "churned": k1, "churn_rate_pct": round(p1 * 100, 1)},
        "control": {"n": n2, "churned": k2, "churn_rate_pct": round(p2 * 100, 1)},
        "difference_pts": round(diff * 100, 1),
        "ci_95_low_pts": round(ci_low * 100, 1),
        "ci_95_high_pts": round(ci_high * 100, 1),
        "p_value": round(float(p_value), 4),
        "statistically_significant": bool(significant),
        "small_sample_warning": bool(small_sample),
        "verdict": verdict,
        "warning_text": (
            "Small sample warning: at least one group has fewer than 30 customers. Results can swing heavily by chance."
            if small_sample
            else None
        ),
    }


def make_synthetic_campaign_demo(seed: int = 42) -> dict[str, Any]:
    """Generate a clearly labeled SYNTHETIC demo experiment result for exploration."""
    rng = np.random.default_rng(seed)
    n_arm = 200
    offer_outcomes = rng.binomial(1, 0.34, size=n_arm)
    ctrl_outcomes = rng.binomial(1, 0.46, size=n_arm)
    df = pd.DataFrame({
        "group": ["offer"] * n_arm + ["control"] * n_arm,
        "outcome_churned": np.concatenate([offer_outcomes, ctrl_outcomes]),
    })
    return analyze_campaign_outcomes(df, is_synthetic_demo=True)


# --- #4 REASON-BASED RISK GROUPS ---
CLUSTER_ACTION_MAP: dict[str, str] = {
    "Contract": "Offer a discounted 1-year or 2-year lock-in plan.",
    "tenure": "Run a guided 30/60/90-day onboarding check-in.",
    "InternetService": "Audit fiber speed/reliability and review bundle pricing.",
    "PaymentMethod": "Offer a bill credit to switch from electronic check to auto-pay.",
    "MonthlyCharges": "Send a plan right-sizing review to remove unused spend.",
    "TechSupport": "Trial complimentary tech support for 3 months.",
    "OnlineSecurity": "Bundle an introductory online security add-on.",
    "PaperlessBilling": "Clarify monthly bill breakdown with renewal reminders.",
    "TotalCharges": "Recognize cumulative loyalty with targeted perk credits.",
}


def compute_reason_based_clusters(
    scored_df: pd.DataFrame,
    explainer: Any,
    min_risk_level: str = "Medium",
    max_rows: int = 1200,
) -> dict[str, Any]:
    """Cluster at-risk customers using K-Means on their grouped SHAP values (k=2..6 by silhouette score)."""
    allowed = {"Medium", "High"} if min_risk_level == "Medium" else {"High"}
    sub = scored_df[scored_df["risk_level"].isin(allowed)].copy()
    if len(sub) < 12:
        return {
            "best_k": 0,
            "silhouette_score": 0.0,
            "silhouette_scores": [],
            "total_clustered": int(len(sub)),
            "groups": [],
            "note": "Need at least 12 at-risk customers to form meaningful reason-based groups.",
        }

    if len(sub) > max_rows:
        sub = sub.sample(n=max_rows, random_state=config.RANDOM_SEED).reset_index(drop=True)
    else:
        sub = sub.reset_index(drop=True)

    # Compute grouped SHAP matrix directly in vectorized numpy
    X_trans = explainer.preprocessor.transform(sub[config.FEATURE_COLUMNS])
    shap_raw = np.asarray(explainer.explainer.shap_values(X_trans), dtype=float)
    grouped = np.zeros((shap_raw.shape[0], len(config.FEATURE_COLUMNS)), dtype=float)
    feat_to_idx = {f: i for i, f in enumerate(config.FEATURE_COLUMNS)}
    for col_idx, base_feat in enumerate(explainer.base_features):
        if base_feat in feat_to_idx:
            grouped[:, feat_to_idx[base_feat]] += shap_raw[:, col_idx]

    # Pick k in 2..6 by silhouette score
    best_k = 2
    best_sil = -1.0
    best_labels = None
    scores_list = []

    max_k = min(6, len(sub) - 1)
    for k in range(2, max_k + 1):
        km = KMeans(n_clusters=k, random_state=config.RANDOM_SEED, n_init=10)
        labels = km.fit_predict(grouped)
        sil = float(silhouette_score(grouped, labels))
        scores_list.append({"k": k, "silhouette": round(sil, 4)})
        if sil > best_sil:
            best_sil = sil
            best_k = k
            best_labels = labels

    sub["cluster"] = best_labels
    groups = []
    for cid in range(best_k):
        mask = sub["cluster"] == cid
        c_df = sub[mask]
        c_shap = grouped[mask.to_numpy()]
        mean_shap = c_shap.mean(axis=0)
        top_idx = np.argsort(mean_shap)[::-1][:3]
        top_reasons = [
            {
                "feature": config.FEATURE_COLUMNS[i],
                "label": config.FEATURE_LABELS.get(config.FEATURE_COLUMNS[i], config.FEATURE_COLUMNS[i]),
                "mean_shap": round(float(mean_shap[i]), 3),
            }
            for i in top_idx
            if mean_shap[i] > 0.02
        ]
        if not top_reasons:
            best_abs = int(np.argmax(np.abs(mean_shap)))
            top_reasons = [{
                "feature": config.FEATURE_COLUMNS[best_abs],
                "label": config.FEATURE_LABELS.get(config.FEATURE_COLUMNS[best_abs], config.FEATURE_COLUMNS[best_abs]),
                "mean_shap": round(float(mean_shap[best_abs]), 3),
            }]

        lead_feat = top_reasons[0]["feature"]
        lead_lbl = top_reasons[0]["label"]
        second_lbl = top_reasons[1]["label"] if len(top_reasons) > 1 else ""
        name = f"{lead_lbl} + {second_lbl}" if second_lbl else f"{lead_lbl}-driven risk"
        action = CLUSTER_ACTION_MAP.get(lead_feat, "Run a short check-in survey and test a tailored retention offer.")

        groups.append({
            "cluster_id": int(cid + 1),
            "name": name,
            "size": int(len(c_df)),
            "share_pct": round(float(len(c_df) / len(sub) * 100), 1),
            "avg_risk_pct": round(float(c_df["probability_pct"].mean()), 1),
            "monthly_revenue_at_risk": round(float(c_df["revenue_at_risk"].sum()), 2),
            "top_reasons": top_reasons,
            "suggested_action": action,
            "sample_customer_ids": c_df[config.ID_COL].head(5).tolist(),
        })

    groups.sort(key=lambda g: g["monthly_revenue_at_risk"], reverse=True)

    return {
        "best_k": int(best_k),
        "silhouette_score": round(best_sil, 4),
        "silhouette_scores": scores_list,
        "total_clustered": int(len(sub)),
        "min_risk_level": min_risk_level,
        "groups": groups,
        "note": (
            f"Grouped {len(sub):,} at-risk customers into {best_k} clusters by why the model flags them "
            f"(K-Means on grouped SHAP values; best silhouette score {best_sil:.3f})."
        ),
    }


# --- #11 PORTFOLIO SCENARIO LAB ---
def run_portfolio_scenario(
    scored_df: pd.DataFrame,
    pipeline: Pipeline,
    filter_contract: str | None = None,
    filter_risk: str | None = None,
    filter_internet: str | None = None,
    filter_payment: str | None = None,
    change_feature: str = "Contract",
    change_value: str = "One year",
    adoption_rate: float = 0.30,
    price_delta: float | None = None,
) -> dict[str, Any]:
    """Simulate applying an actionable change to a filtered segment at a given adoption rate."""
    if change_feature in IMMUTABLE_FEATURES:
        raise ValueError(f"'{change_feature}' cannot be changed in a simulation.")
    if change_feature not in config.ALLOWED_CATEGORIES:
        raise ValueError(f"Unsupported feature '{change_feature}'.")
    if change_value not in config.ALLOWED_CATEGORIES[change_feature]:
        raise ValueError(f"Invalid value '{change_value}' for {change_feature}.")
    if not (0.0 < adoption_rate <= 1.0):
        raise ValueError("Adoption rate must be between 1% and 100%.")

    df = scored_df.copy()
    mask = pd.Series(True, index=df.index)
    if filter_contract and filter_contract != "All":
        mask &= df["Contract"] == filter_contract
    if filter_risk and filter_risk != "All":
        mask &= df["risk_level"] == filter_risk
    if filter_internet and filter_internet != "All":
        mask &= df["InternetService"] == filter_internet
    if filter_payment and filter_payment != "All":
        mask &= df["PaymentMethod"] == filter_payment

    # Also skip invalid service combinations automatically
    if change_feature in config.INTERNET_ADDON_COLUMNS:
        mask &= df["InternetService"] != "No"
    if change_feature == "MultipleLines":
        mask &= df["PhoneService"] != "No"

    # Only affect customers who don't already have the target value
    mask &= df[change_feature] != change_value

    matched_df = df[mask].copy()
    before_avg_prob = float(df["probability"].mean())
    before_high = int((df["risk_level"] == "High").sum())
    before_rev_risk = float(df["revenue_at_risk"].sum())

    if matched_df.empty:
        return {
            "is_simulation": True,
            "matched_customers": 0,
            "expected_adopters": 0,
            "before": {
                "avg_risk_pct": round(before_avg_prob * 100, 1),
                "high_risk_count": before_high,
                "monthly_revenue_at_risk": round(before_rev_risk, 2),
            },
            "after": {
                "avg_risk_pct": round(before_avg_prob * 100, 1),
                "high_risk_count": before_high,
                "monthly_revenue_at_risk": round(before_rev_risk, 2),
            },
            "delta": {
                "avg_risk_pts": 0.0,
                "high_risk_count": 0,
                "monthly_revenue_at_risk": 0.0,
            },
            "disclaimer": "No customers matched those filters (or all already have that value). Simulation only.",
        }

    # Build counterfactual copy with price rule reused from #2
    rules = dict(DEFAULT_PRICE_DELTAS)
    if price_delta is not None:
        rules[change_feature] = {change_value: float(price_delta)}

    mod_df = matched_df.copy()
    mod_df[change_feature] = change_value
    mod_monthly = [
        apply_price_delta({"MonthlyCharges": m}, [(change_feature, change_value)], rules)
        for m in matched_df["MonthlyCharges"].to_numpy(dtype=float)
    ]
    mod_df["MonthlyCharges"] = mod_monthly
    new_probs = pipeline.predict_proba(mod_df[config.FEATURE_COLUMNS])[:, 1]

    # Blend by adoption_rate for expected portfolio totals
    old_probs = matched_df["probability"].to_numpy(dtype=float)
    old_rev = matched_df["revenue_at_risk"].to_numpy(dtype=float)
    new_rev = new_probs * np.array(mod_monthly, dtype=float)

    blended_probs = old_probs * (1.0 - adoption_rate) + new_probs * adoption_rate
    blended_rev = old_rev * (1.0 - adoption_rate) + new_rev * adoption_rate

    after_probs_all = df["probability"].to_numpy(dtype=float).copy()
    after_rev_all = df["revenue_at_risk"].to_numpy(dtype=float).copy()
    idx_pos = df.index.get_indexer(matched_df.index)
    after_probs_all[idx_pos] = blended_probs
    after_rev_all[idx_pos] = blended_rev

    # For discrete High-risk count, apply change to deterministic top fraction == adoption_rate
    n_adopt = int(round(len(matched_df) * adoption_rate))
    after_high_delta = 0
    if n_adopt > 0:
        old_high_flags = (old_probs[:n_adopt] >= config.RISK_MEDIUM_MAX).astype(int)
        new_high_flags = (new_probs[:n_adopt] >= config.RISK_MEDIUM_MAX).astype(int)
        after_high_delta = int(new_high_flags.sum() - old_high_flags.sum())

    after_avg_prob = float(after_probs_all.mean())
    after_rev_risk = float(after_rev_all.sum())
    after_high = max(0, before_high + after_high_delta)

    return {
        "is_simulation": True,
        "matched_customers": int(len(matched_df)),
        "expected_adopters": n_adopt,
        "change": {
            "feature": change_feature,
            "label": config.FEATURE_LABELS.get(change_feature, change_feature),
            "value": change_value,
            "adoption_rate_pct": round(adoption_rate * 100, 0),
            "price_delta": round(float(rules.get(change_feature, {}).get(change_value, 0.0)), 2),
        },
        "before": {
            "avg_risk_pct": round(before_avg_prob * 100, 2),
            "high_risk_count": before_high,
            "monthly_revenue_at_risk": round(before_rev_risk, 2),
        },
        "after": {
            "avg_risk_pct": round(after_avg_prob * 100, 2),
            "high_risk_count": after_high,
            "monthly_revenue_at_risk": round(after_rev_risk, 2),
        },
        "delta": {
            "avg_risk_pts": round((after_avg_prob - before_avg_prob) * 100, 2),
            "high_risk_count": int(after_high - before_high),
            "monthly_revenue_at_risk": round(after_rev_risk - before_rev_risk, 2),
        },
        "disclaimer": (
            "Simulation only: this shows what the model predicts under historical patterns — "
            "it does not guarantee real customers will accept the offer or stay."
        ),
    }
