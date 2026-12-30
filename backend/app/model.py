"""Scikit-learn training pipeline, evaluation, and threshold analysis."""

from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.dummy import DummyClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    average_precision_score,
    brier_score_loss,
    confusion_matrix,
    f1_score,
    precision_recall_curve,
    precision_score,
    recall_score,
    roc_auc_score,
    roc_curve,
)
from sklearn.calibration import calibration_curve
from sklearn.model_selection import GridSearchCV, StratifiedKFold, cross_val_predict, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

from . import config


def build_pipeline(C: float = 1.0) -> Pipeline:
    """Create the single sklearn Pipeline used for both training and inference.

    - Numeric: median imputation + standard scaling
    - Categorical: most-frequent imputation + one-hot encoding (handle_unknown='ignore')
    - Model: LogisticRegression without class weighting so probabilities stay calibrated.
    """
    numeric_transformer = Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="median")),
            ("scaler", StandardScaler()),
        ]
    )

    categorical_transformer = Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="most_frequent")),
            (
                "encoder",
                OneHotEncoder(
                    handle_unknown="ignore",
                    sparse_output=False,
                ),
            ),
        ]
    )

    preprocessor = ColumnTransformer(
        transformers=[
            ("num", numeric_transformer, config.NUMERIC_FEATURES),
            ("cat", categorical_transformer, config.CATEGORICAL_FEATURES),
        ],
        remainder="drop",
    )

    clf = LogisticRegression(
        C=C,
        max_iter=1000,
        random_state=config.RANDOM_SEED,
    )

    return Pipeline(
        steps=[
            ("preprocessor", preprocessor),
            ("classifier", clf),
        ]
    )


def get_transformed_feature_names(pipeline: Pipeline) -> list[str]:
    """Return ordered output feature names from the ColumnTransformer."""
    preprocessor: ColumnTransformer = pipeline.named_steps["preprocessor"]
    names: list[str] = []
    names.extend(config.NUMERIC_FEATURES)
    cat_encoder: OneHotEncoder = preprocessor.named_transformers_["cat"].named_steps["encoder"]
    encoded_names = cat_encoder.get_feature_names_out(config.CATEGORICAL_FEATURES).tolist()
    names.extend(encoded_names)
    return names


def map_encoded_feature_to_base(encoded_name: str) -> str:
    """Map an encoded column name (e.g. 'Contract_Month-to-month') back to its base feature."""
    if encoded_name in config.NUMERIC_FEATURES:
        return encoded_name
    for cat in sorted(config.CATEGORICAL_FEATURES, key=len, reverse=True):
        prefix = f"{cat}_"
        if encoded_name.startswith(prefix):
            return cat
    return encoded_name


def downsample_curve(
    x_vals: np.ndarray,
    y_vals: np.ndarray,
    thresholds: np.ndarray | None = None,
    max_points: int = 80,
) -> list[dict[str, float]]:
    """Downsample curve points evenly for smooth, fast frontend charts."""
    n = len(x_vals)
    if n == 0:
        return []
    if n <= max_points:
        indices = np.arange(n)
    else:
        indices = np.unique(np.linspace(0, n - 1, max_points, dtype=int))
    points: list[dict[str, float]] = []
    for idx in indices:
        pt: dict[str, float] = {
            "x": round(float(x_vals[idx]), 4),
            "y": round(float(y_vals[idx]), 4),
        }
        if thresholds is not None and idx < len(thresholds):
            thr = float(thresholds[idx])
            if np.isfinite(thr):
                pt["threshold"] = round(thr, 4)
        points.append(pt)
    return points


def find_best_f1_threshold(y_true: np.ndarray, oof_proba: np.ndarray) -> tuple[float, float]:
    """Select the classification threshold strictly from out-of-fold training predictions."""
    best_thr = 0.50
    best_f1 = -1.0
    for thr in np.linspace(0.10, 0.85, 151):
        preds = (oof_proba >= thr).astype(int)
        score = f1_score(y_true, preds, zero_division=0)
        if score > best_f1:
            best_f1 = float(score)
            best_thr = float(thr)
    return round(best_thr, 3), round(best_f1, 4)


def compute_threshold_sweep(y_true: np.ndarray, y_proba: np.ndarray) -> list[dict[str, Any]]:
    """Precompute precision, recall, F1, and flagged counts across thresholds."""
    sweep: list[dict[str, Any]] = []
    n = len(y_true)
    for thr in np.round(np.arange(0.10, 0.91, 0.02), 2):
        preds = (y_proba >= thr).astype(int)
        tn, fp, fn, tp = confusion_matrix(y_true, preds, labels=[0, 1]).ravel()
        flagged = int(preds.sum())
        sweep.append({
            "threshold": float(thr),
            "precision": round(float(precision_score(y_true, preds, zero_division=0)), 4),
            "recall": round(float(recall_score(y_true, preds, zero_division=0)), 4),
            "f1": round(float(f1_score(y_true, preds, zero_division=0)), 4),
            "accuracy": round(float(accuracy_score(y_true, preds)), 4),
            "flagged_count": flagged,
            "flagged_pct": round(flagged / n, 4) if n else 0.0,
            "tp": int(tp),
            "fp": int(fp),
            "fn": int(fn),
            "tn": int(tn),
        })
    return sweep


def train_and_evaluate(
    cleaned_df: pd.DataFrame,
    y: pd.Series,
) -> tuple[Pipeline, dict[str, Any], np.ndarray, pd.DataFrame]:
    """Run stratified split, CV tuning, threshold selection, evaluation, and baseline comparison.

    Returns:
        (best_pipeline, metrics_dict, X_train_transformed, X_test_df)
    """
    X = cleaned_df[config.FEATURE_COLUMNS].copy()
    y_arr = y.astype(int).to_numpy()

    X_train, X_test, y_train, y_test = train_test_split(
        X,
        y_arr,
        test_size=config.TEST_SIZE,
        stratify=y_arr,
        random_state=config.RANDOM_SEED,
    )

    cv = StratifiedKFold(
        n_splits=config.CV_FOLDS,
        shuffle=True,
        random_state=config.RANDOM_SEED,
    )

    # Tune regularization strength C with 5-fold CV
    base_pipeline = build_pipeline()
    param_grid = {"classifier__C": [0.01, 0.05, 0.1, 0.25, 0.5, 1.0, 2.0, 5.0, 10.0]}
    search = GridSearchCV(
        estimator=base_pipeline,
        param_grid=param_grid,
        scoring="roc_auc",
        cv=cv,
        n_jobs=-1,
        refit=True,
    )
    search.fit(X_train, y_train)
    best_pipeline: Pipeline = search.best_estimator_
    best_C = float(search.best_params_["classifier__C"])
    best_cv_auc = float(search.best_score_)

    cv_results_summary = []
    for c_val, mean_score, std_score in zip(
        search.cv_results_["param_classifier__C"],
        search.cv_results_["mean_test_score"],
        search.cv_results_["std_test_score"],
    ):
        cv_results_summary.append({
            "C": float(c_val),
            "mean_roc_auc": round(float(mean_score), 4),
            "std_roc_auc": round(float(std_score), 4),
        })

    # Choose classification threshold ONLY from out-of-fold training predictions
    oof_pipeline = build_pipeline(C=best_C)
    oof_proba = cross_val_predict(
        oof_pipeline,
        X_train,
        y_train,
        cv=cv,
        method="predict_proba",
        n_jobs=-1,
    )[:, 1]
    selected_threshold, oof_best_f1 = find_best_f1_threshold(y_train, oof_proba)

    # Evaluate on held-out test set
    test_proba = best_pipeline.predict_proba(X_test)[:, 1]
    test_preds = (test_proba >= selected_threshold).astype(int)
    test_preds_default = (test_proba >= 0.50).astype(int)

    tn, fp, fn, tp = confusion_matrix(y_test, test_preds, labels=[0, 1]).ravel()

    # Baseline: DummyClassifier(strategy="prior") on exact same split
    dummy = DummyClassifier(strategy="prior")
    dummy.fit(X_train, y_train)
    dummy_proba = dummy.predict_proba(X_test)[:, 1]
    dummy_preds = dummy.predict(X_test)

    # Curves
    fpr, tpr, roc_thr = roc_curve(y_test, test_proba)
    prec_curve, rec_curve, pr_thr = precision_recall_curve(y_test, test_proba)
    prob_true, prob_pred = calibration_curve(y_test, test_proba, n_bins=10, strategy="quantile")

    roc_points = downsample_curve(fpr, tpr, roc_thr, max_points=70)
    pr_points = downsample_curve(rec_curve, prec_curve, pr_thr, max_points=70)
    calibration_points = [
        {"predicted": round(float(pp), 4), "actual": round(float(pt), 4)}
        for pp, pt in zip(prob_pred, prob_true)
    ]

    threshold_sweep = compute_threshold_sweep(y_test, test_proba)

    # Preprocessed training matrix for SHAP background masker
    X_train_transformed = best_pipeline.named_steps["preprocessor"].transform(X_train)

    metrics: dict[str, Any] = {
        "model_name": "Logistic Regression",
        "random_seed": config.RANDOM_SEED,
        "test_size": config.TEST_SIZE,
        "cv_folds": config.CV_FOLDS,
        "train_rows": int(len(X_train)),
        "test_rows": int(len(X_test)),
        "best_C": best_C,
        "cv_best_roc_auc": round(best_cv_auc, 4),
        "cv_results": cv_results_summary,
        "class_weighting": "none (preserves realistic probabilities)",
        "selected_threshold": selected_threshold,
        "threshold_selection_method": "Best F1 score on 5-fold out-of-fold training predictions",
        "oof_f1_at_threshold": oof_best_f1,
        "test_metrics": {
            "accuracy": round(float(accuracy_score(y_test, test_preds)), 4),
            "precision": round(float(precision_score(y_test, test_preds, zero_division=0)), 4),
            "recall": round(float(recall_score(y_test, test_preds, zero_division=0)), 4),
            "f1": round(float(f1_score(y_test, test_preds, zero_division=0)), 4),
            "roc_auc": round(float(roc_auc_score(y_test, test_proba)), 4),
            "pr_auc": round(float(average_precision_score(y_test, test_proba)), 4),
            "brier_score": round(float(brier_score_loss(y_test, test_proba)), 4),
        },
        "test_metrics_at_050": {
            "accuracy": round(float(accuracy_score(y_test, test_preds_default)), 4),
            "precision": round(float(precision_score(y_test, test_preds_default, zero_division=0)), 4),
            "recall": round(float(recall_score(y_test, test_preds_default, zero_division=0)), 4),
            "f1": round(float(f1_score(y_test, test_preds_default, zero_division=0)), 4),
        },
        "confusion_matrix": {
            "tn": int(tn),
            "fp": int(fp),
            "fn": int(fn),
            "tp": int(tp),
        },
        "baseline_dummy": {
            "strategy": "Always predicts majority class probability (prior)",
            "accuracy": round(float(accuracy_score(y_test, dummy_preds)), 4),
            "precision": round(float(precision_score(y_test, dummy_preds, zero_division=0)), 4),
            "recall": round(float(recall_score(y_test, dummy_preds, zero_division=0)), 4),
            "f1": round(float(f1_score(y_test, dummy_preds, zero_division=0)), 4),
            "roc_auc": round(float(roc_auc_score(y_test, dummy_proba)), 4),
            "pr_auc": round(float(average_precision_score(y_test, dummy_proba)), 4),
            "brier_score": round(float(brier_score_loss(y_test, dummy_proba)), 4),
        },
        "curves": {
            "roc": roc_points,
            "pr": pr_points,
            "calibration": calibration_points,
        },
        "threshold_sweep": threshold_sweep,
        "metric_explanations": {
            "roc_auc": "How well the model ranks likely leavers above likely stayers (0.50 is guessing, 1.00 is perfect).",
            "pr_auc": "How reliable the model stays at finding leavers when churn is the smaller group.",
            "precision": "Of the customers flagged as likely to leave, how many actually left.",
            "recall": "Of all customers who actually left, how many the model caught.",
            "f1": "Single balance score combining precision and recall.",
            "accuracy": "Share of all yes/no predictions that matched reality.",
            "brier_score": "Average squared error of predicted probabilities (lower is better; 0.00 is perfect).",
            "confusion_matrix": "Exact counts of caught leavers, missed leavers, false alarms, and correct stayers.",
            "calibration": "Checks whether a 40% predicted risk actually turns into about 40% leaving in reality.",
        },
        "limitations": [
            "Patterns reflect past correlations in this dataset, not proven cause-and-effect.",
            "The dataset contains no calendar dates, so it cannot capture seasonal trends or changes over time.",
            "Customer service tickets, pricing competitors, and outage logs are not included in the data.",
            "A model trained on IBM Telco data should be re-trained before relying on it for a different industry.",
            "Retention suggestions are ideas to test with small experiments, not guaranteed outcomes.",
        ],
    }

    return best_pipeline, metrics, X_train_transformed, X_test
