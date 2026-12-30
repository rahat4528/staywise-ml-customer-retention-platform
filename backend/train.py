"""Training entrypoint for StayWise (base model + all advanced artifacts).

Run from backend/:
    python train.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.model_selection import train_test_split

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app import config
from app.data import build_data_review_report, load_sample_dataset
from app.explain import ChurnExplainer
from app.features_core import fit_bootstrap_ensemble, fit_neighbor_and_ood_index
from app.features_monitoring import (
    build_drift_baseline,
    compute_churn_timing_curves,
    compute_fairness_audit,
)
from app.model import train_and_evaluate


def build_verified_sample_profiles(pipeline) -> list[dict]:
    """Create 3 realistic sample profiles (Low, Medium, High) verified against the trained model."""
    candidates = [
        {
            "id": "low",
            "name": "Loyal Family Plan",
            "expected_risk": "Low",
            "description": "Long-tenured customer on a two-year contract with automatic billing and support add-ons.",
            "profile": {
                "customerID": "DEMO-LOW-01",
                "gender": "Female",
                "SeniorCitizen": "No",
                "Partner": "Yes",
                "Dependents": "Yes",
                "tenure": 64,
                "PhoneService": "Yes",
                "MultipleLines": "Yes",
                "InternetService": "DSL",
                "OnlineSecurity": "Yes",
                "OnlineBackup": "Yes",
                "DeviceProtection": "Yes",
                "TechSupport": "Yes",
                "StreamingTV": "No",
                "StreamingMovies": "No",
                "Contract": "Two year",
                "PaperlessBilling": "No",
                "PaymentMethod": "Credit card (automatic)",
                "MonthlyCharges": 72.5,
                "TotalCharges": 4640.0,
            },
        },
        {
            "id": "medium",
            "name": "Growing Fiber Customer",
            "expected_risk": "Medium",
            "description": "Mid-tenure fiber customer paying monthly by bank transfer with partial add-ons.",
            "profile": {
                "customerID": "DEMO-MED-01",
                "gender": "Male",
                "SeniorCitizen": "No",
                "Partner": "Yes",
                "Dependents": "No",
                "tenure": 18,
                "PhoneService": "Yes",
                "MultipleLines": "No",
                "InternetService": "Fiber optic",
                "OnlineSecurity": "No",
                "OnlineBackup": "Yes",
                "DeviceProtection": "No",
                "TechSupport": "No",
                "StreamingTV": "Yes",
                "StreamingMovies": "No",
                "Contract": "Month-to-month",
                "PaperlessBilling": "Yes",
                "PaymentMethod": "Bank transfer (automatic)",
                "MonthlyCharges": 85.0,
                "TotalCharges": 1530.0,
            },
        },
        {
            "id": "high",
            "name": "New Month-to-Month Account",
            "expected_risk": "High",
            "description": "Brand-new fiber customer paying by electronic check without security or tech support.",
            "profile": {
                "customerID": "DEMO-HIGH-01",
                "gender": "Female",
                "SeniorCitizen": "Yes",
                "Partner": "No",
                "Dependents": "No",
                "tenure": 2,
                "PhoneService": "Yes",
                "MultipleLines": "Yes",
                "InternetService": "Fiber optic",
                "OnlineSecurity": "No",
                "OnlineBackup": "No",
                "DeviceProtection": "No",
                "TechSupport": "No",
                "StreamingTV": "Yes",
                "StreamingMovies": "Yes",
                "Contract": "Month-to-month",
                "PaperlessBilling": "Yes",
                "PaymentMethod": "Electronic check",
                "MonthlyCharges": 102.45,
                "TotalCharges": 204.9,
            },
        },
    ]

    verified = []
    for item in candidates:
        df_one = pd.DataFrame([item["profile"]])[config.FEATURE_COLUMNS]
        prob = float(pipeline.predict_proba(df_one)[0, 1])
        risk = config.get_risk_level(prob)
        if risk != item["expected_risk"]:
            raise RuntimeError(
                f"Sample profile '{item['id']}' scored {prob:.3f} ({risk}), expected {item['expected_risk']}!"
            )
        verified.append({
            **item,
            "verified_probability": round(prob, 4),
            "verified_risk_level": risk,
        })
    return verified


def main() -> None:
    config.ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)

    print("1. Loading and cleaning dataset...")
    cleaned_df, y, raw_report, is_synthetic = load_sample_dataset()
    data_report = build_data_review_report(cleaned_df, raw_report)
    config.DATA_REPORT_PATH.write_text(json.dumps(data_report, indent=2), encoding="utf-8")
    print(
        f"   Loaded {data_report['clean_rows']:,} clean rows "
        f"(duplicates removed: {data_report['duplicate_rows_removed']}, "
        f"blank TotalCharges fixed: {data_report['blank_total_charges_fixed']}, "
        f"churn rate: {data_report['class_balance']['churn_rate'] * 100:.2f}%)"
    )

    print("2. Training Logistic Regression pipeline with 5-fold CV...")
    best_pipeline, metrics, X_train_transformed, X_test_df = train_and_evaluate(cleaned_df, y)
    metrics["dataset"] = {
        "source_name": config.DATASET_SOURCE_NAME,
        "source_url": config.DATASET_SOURCE_URL,
        "is_synthetic": is_synthetic,
        "clean_rows": data_report["clean_rows"],
        "churn_rate": data_report["class_balance"]["churn_rate"],
        "has_dates": False,
    }

    print(
        f"   Best C={metrics['best_C']} | CV ROC-AUC={metrics['cv_best_roc_auc']:.4f} | "
        f"OOF threshold={metrics['selected_threshold']:.3f} (F1={metrics['oof_f1_at_threshold']:.4f})"
    )
    tm = metrics["test_metrics"]
    print(
        f"   Test: ROC-AUC={tm['roc_auc']:.4f}, PR-AUC={tm['pr_auc']:.4f}, "
        f"Precision={tm['precision']:.4f}, Recall={tm['recall']:.4f}, "
        f"F1={tm['f1']:.4f}, Brier={tm['brier_score']:.4f}"
    )

    print("3. Building SHAP LinearExplainer & verifying log-odds additivity...")
    explainer = ChurnExplainer(best_pipeline, X_train_transformed)
    verify_sample = X_test_df.head(100).reset_index(drop=True)
    additivity = explainer.verify_additivity(verify_sample)
    if not additivity["verified"]:
        raise RuntimeError(f"SHAP additivity check failed! Max error: {additivity['max_abs_error']}")
    print(f"   Additivity verified on {additivity['samples_checked']} test rows (max error: {additivity['max_abs_error']:.2e})")

    global_importance = explainer.compute_global_importance(X_test_df.head(600).reset_index(drop=True))
    metrics["shap_verification"] = additivity
    metrics["global_importance"] = global_importance
    metrics["top_driver_summary"] = [
        f"{item['label']} ({item['strength']})" for item in global_importance[:5]
    ]

    print("4. Verifying 3 sample profiles (Low / Medium / High)...")
    sample_profiles = build_verified_sample_profiles(best_pipeline)
    for sp in sample_profiles:
        print(f"   {sp['name']}: {sp['verified_probability'] * 100:.1f}% -> {sp['verified_risk_level']} risk")

    # Recreate the exact stratified split for training-only advanced artifacts
    y_arr = y.astype(int).to_numpy()
    idx_train, idx_test = train_test_split(
        np.arange(len(cleaned_df)),
        test_size=config.TEST_SIZE,
        stratify=y_arr,
        random_state=config.RANDOM_SEED,
    )
    train_df = cleaned_df.iloc[idx_train].reset_index(drop=True)
    test_df = cleaned_df.iloc[idx_test].reset_index(drop=True)
    y_train = y_arr[idx_train]
    y_test = y_arr[idx_test]

    print("5. Training 100 bootstrap models (#7 Score Confidence Range)...")
    bootstrap = fit_bootstrap_ensemble(
        X_train_transformed,
        y_train,
        best_C=metrics["best_C"],
        n_models=100,
        seed=config.RANDOM_SEED,
    )

    print("6. Building NearestNeighbors & OOD index (#5 Similar Customers & #8 Unfamiliar Warning)...")
    neighbor_bundle = fit_neighbor_and_ood_index(
        train_df,
        X_train_transformed,
        y_train,
        train_ids=train_df[config.ID_COL].astype(str).tolist(),
    )
    print(f"   OOD distance limits: p95={neighbor_bundle['dist_p95']:.3f}, p99={neighbor_bundle['dist_p99']:.3f}")

    print("7. Building Data Drift PSI baseline (#9)...")
    drift_baseline = build_drift_baseline(train_df)

    print("8. Computing Kaplan-Meier Churn Timing Curves (#6, lifelines)...")
    survival_data = compute_churn_timing_curves(cleaned_df)

    print("9. Running Fairness Check (#10, fairlearn MetricFrame)...")
    test_proba = best_pipeline.predict_proba(test_df[config.FEATURE_COLUMNS])[:, 1]
    test_preds = (test_proba >= metrics["selected_threshold"]).astype(int)
    fairness_data = compute_fairness_audit(test_df, y_test, test_preds)

    print("10. Saving all artifacts...")
    joblib.dump(best_pipeline, config.MODEL_PATH)
    joblib.dump(explainer, config.EXPLAINER_PATH)
    joblib.dump(
        {"bootstrap": bootstrap, "neighbors": neighbor_bundle},
        config.ADVANCED_PATH,
        compress=3,
    )
    config.METRICS_PATH.write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    config.SAMPLE_PROFILES_PATH.write_text(json.dumps(sample_profiles, indent=2), encoding="utf-8")
    config.SURVIVAL_PATH.write_text(json.dumps(survival_data, indent=2), encoding="utf-8")
    config.FAIRNESS_PATH.write_text(json.dumps(fairness_data, indent=2), encoding="utf-8")
    config.DRIFT_BASELINE_PATH.write_text(json.dumps(drift_baseline, indent=2), encoding="utf-8")
    print(f"   Saved all artifacts in {config.ARTIFACTS_DIR}")


if __name__ == "__main__":
    main()
