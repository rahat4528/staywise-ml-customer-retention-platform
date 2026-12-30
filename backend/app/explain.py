"""SHAP LinearExplainer integration with grouped feature aggregation and log-odds verification."""

from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd
import shap
from sklearn.pipeline import Pipeline

from . import config
from .model import get_transformed_feature_names, map_encoded_feature_to_base


class ChurnExplainer:
    """Wraps SHAP LinearExplainer for a fitted StayWise sklearn Pipeline."""

    def __init__(self, pipeline: Pipeline, background_transformed: np.ndarray):
        self.pipeline = pipeline
        self.preprocessor = pipeline.named_steps["preprocessor"]
        self.classifier = pipeline.named_steps["classifier"]
        self.encoded_names = get_transformed_feature_names(pipeline)
        self.base_features = [map_encoded_feature_to_base(name) for name in self.encoded_names]

        # Build SHAP LinearExplainer using training data mean/covariance background.
        # Interventional masker directly guarantees base_value + sum(shap_values) == model log-odds.
        masker = shap.maskers.Independent(background_transformed, max_samples=min(500, len(background_transformed)))
        self.explainer = shap.LinearExplainer(self.classifier, masker)
        self.expected_value = float(np.atleast_1d(self.explainer.expected_value)[0])

    def _group_shap_vector(self, shap_row: np.ndarray) -> dict[str, float]:
        grouped: dict[str, float] = {feat: 0.0 for feat in config.FEATURE_COLUMNS}
        for val, base_feat in zip(shap_row, self.base_features):
            if base_feat not in grouped:
                grouped[base_feat] = 0.0
            grouped[base_feat] += float(val)
        return grouped

    def compute_global_importance(self, X_sample_df: pd.DataFrame) -> list[dict[str, Any]]:
        """Compute mean absolute grouped SHAP value for each original feature."""
        X_trans = self.preprocessor.transform(X_sample_df[config.FEATURE_COLUMNS])
        shap_vals = self.explainer.shap_values(X_trans)
        shap_matrix = np.asarray(shap_vals, dtype=float)

        # Group one-hot columns per row BEFORE taking mean(|.|) so categorical features aren't distorted
        grouped_matrix = np.zeros((shap_matrix.shape[0], len(config.FEATURE_COLUMNS)), dtype=float)
        feat_to_idx = {f: i for i, f in enumerate(config.FEATURE_COLUMNS)}
        for col_idx, base_feat in enumerate(self.base_features):
            if base_feat in feat_to_idx:
                grouped_matrix[:, feat_to_idx[base_feat]] += shap_matrix[:, col_idx]

        mean_abs = np.mean(np.abs(grouped_matrix), axis=0)
        max_val = float(mean_abs.max()) if len(mean_abs) and mean_abs.max() > 0 else 1.0

        items = []
        for feat, val in zip(config.FEATURE_COLUMNS, mean_abs):
            items.append({
                "feature": feat,
                "label": config.FEATURE_LABELS.get(feat, feat),
                "mean_abs_shap": round(float(val), 4),
                "strength": config.get_strength_label(float(val)),
                "relative_importance": round(float(val / max_val), 4),
            })
        items.sort(key=lambda x: x["mean_abs_shap"], reverse=True)
        return items

    def verify_additivity(self, X_sample_df: pd.DataFrame, tolerance: float = 1e-4) -> dict[str, Any]:
        """Confirm base value + sum(grouped SHAP values) equals model log-odds."""
        X_trans = self.preprocessor.transform(X_sample_df[config.FEATURE_COLUMNS])
        shap_vals = np.asarray(self.explainer.shap_values(X_trans), dtype=float)
        model_log_odds = np.asarray(self.classifier.decision_function(X_trans), dtype=float)

        max_err = 0.0
        for i in range(len(X_sample_df)):
            grouped = self._group_shap_vector(shap_vals[i])
            reconstructed = self.expected_value + sum(grouped.values())
            err = abs(reconstructed - float(model_log_odds[i]))
            if err > max_err:
                max_err = err

        return {
            "samples_checked": int(len(X_sample_df)),
            "expected_base_value": round(self.expected_value, 6),
            "max_abs_error": float(max_err),
            "tolerance": tolerance,
            "verified": bool(max_err <= tolerance),
        }

    def explain_customer(self, customer_df: pd.DataFrame) -> dict[str, Any]:
        """Explain a single 1-row customer DataFrame."""
        row = customer_df[config.FEATURE_COLUMNS].iloc[[0]]
        X_trans = self.preprocessor.transform(row)
        shap_vals = np.asarray(self.explainer.shap_values(X_trans), dtype=float)[0]
        model_log_odds = float(self.classifier.decision_function(X_trans)[0])
        probability = float(self.pipeline.predict_proba(row)[0, 1])

        grouped = self._group_shap_vector(shap_vals)
        shap_sum = float(sum(grouped.values()))
        reconstructed = self.expected_value + shap_sum
        abs_error = abs(reconstructed - model_log_odds)

        max_abs = max((abs(v) for v in grouped.values()), default=0.0) or 1.0

        factors: list[dict[str, Any]] = []
        for feat, val in grouped.items():
            raw_value = row.iloc[0][feat]
            if pd.isna(raw_value):
                display_value: Any = "Missing (imputed)"
            elif isinstance(raw_value, (np.floating, float)):
                display_value = round(float(raw_value), 2)
            elif isinstance(raw_value, (np.integer, int)):
                display_value = int(raw_value)
            else:
                display_value = str(raw_value)

            abs_val = abs(val)
            if abs_val < 0.01:
                direction = "neutral"
            elif val > 0:
                direction = "raises_risk"
            else:
                direction = "lowers_risk"

            strength = config.get_strength_label(abs_val)
            label = config.FEATURE_LABELS.get(feat, feat)

            if direction == "raises_risk":
                plain_text = f"{label} ({display_value}) gives a {strength.lower()} push toward leaving."
            elif direction == "lowers_risk":
                plain_text = f"{label} ({display_value}) gives a {strength.lower()} push toward staying."
            else:
                plain_text = f"{label} ({display_value}) has minimal impact on this prediction."

            factors.append({
                "feature": feat,
                "label": label,
                "value": display_value,
                "shap_value": round(val, 4),
                "direction": direction,
                "strength": strength,
                "relative_magnitude": round(min(1.0, abs_val / max_abs), 4),
                "plain_text": plain_text,
            })

        factors.sort(key=lambda x: abs(x["shap_value"]), reverse=True)
        top_risk = [f for f in factors if f["direction"] == "raises_risk"][:4]
        top_protective = [f for f in factors if f["direction"] == "lowers_risk"][:4]

        # Plain-English summary
        risk_level = config.get_risk_level(probability)
        parts = [f"This profile has a {probability * 100:.1f}% predicted chance of leaving ({risk_level} risk)."]
        if top_risk:
            top_names = ", ".join(f"{f['label']} ({f['value']})" for f in top_risk[:2])
            parts.append(f"The strongest signals raising risk are {top_names}.")
        if top_protective:
            prot_names = ", ".join(f"{f['label']} ({f['value']})" for f in top_protective[:2])
            parts.append(f"Helping keep this customer are {prot_names}.")
        if not top_risk and not top_protective:
            parts.append("No single attribute stands out strongly from a typical customer.")
        plain_summary = " ".join(parts)

        # Retention suggestions linked to the top factors raising risk
        suggestions: list[dict[str, str]] = []
        seen_titles: set[str] = set()
        for f in top_risk:
            tpl = config.RETENTION_SUGGESTIONS.get(f["feature"])
            if tpl and tpl["title"] not in seen_titles:
                seen_titles.add(tpl["title"])
                suggestions.append({
                    "feature": f["feature"],
                    "feature_label": f["label"],
                    "title": tpl["title"],
                    "action": tpl["action"],
                    "tag": tpl["tag"],
                })
            if len(suggestions) >= 3:
                break
        if not suggestions:
            tpl = config.DEFAULT_RETENTION_SUGGESTION
            suggestions.append({
                "feature": "general",
                "feature_label": "Overall account",
                "title": tpl["title"],
                "action": tpl["action"],
                "tag": tpl["tag"],
            })

        return {
            "probability": probability,
            "factors": factors,
            "top_risk_factors": top_risk,
            "top_protective_factors": top_protective,
            "plain_english_summary": plain_summary,
            "pattern_disclaimer": (
                "These factors describe patterns the model learned from historical data, "
                "not proven causes. Scores show relative push on log-odds, not percentage points."
            ),
            "suggestions": suggestions,
            "log_odds_check": {
                "base_value": round(self.expected_value, 6),
                "shap_sum": round(shap_sum, 6),
                "reconstructed_log_odds": round(reconstructed, 6),
                "model_log_odds": round(model_log_odds, 6),
                "abs_error": float(abs_error),
                "verified": bool(abs_error <= 1e-4),
            },
        }
