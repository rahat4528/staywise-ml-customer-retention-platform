export type RiskLevel = "Low" | "Medium" | "High";

export interface FactorExplanation {
  feature: string;
  label: string;
  value: string | number;
  shap_value: number;
  direction: "raises_risk" | "lowers_risk" | "neutral";
  strength: "Strong" | "Moderate" | "Slight" | "Minimal";
  relative_magnitude: number;
  plain_text: string;
}

export interface RetentionSuggestion {
  feature: string;
  feature_label: string;
  title: string;
  action: string;
  tag: string;
}

export interface LogOddsCheck {
  base_value: number;
  shap_sum: number;
  reconstructed_log_odds: number;
  model_log_odds: number;
  abs_error: number;
  verified: boolean;
}

export interface PredictResponse {
  probability: number;
  probability_pct: number;
  risk_level: RiskLevel;
  risk_label: string;
  predicted_churn: boolean;
  classification_threshold: number;
  monthly_revenue_at_risk: number;
  factors: FactorExplanation[];
  top_risk_factors: FactorExplanation[];
  top_protective_factors: FactorExplanation[];
  plain_english_summary: string;
  pattern_disclaimer: string;
  suggestions: RetentionSuggestion[];
  log_odds_check: LogOddsCheck;
  unknown_categories: string[];
}

export interface CustomerProfile {
  customerID?: string;
  gender: string;
  SeniorCitizen: string;
  Partner: string;
  Dependents: string;
  tenure: number;
  PhoneService: string;
  MultipleLines: string;
  InternetService: string;
  OnlineSecurity: string;
  OnlineBackup: string;
  DeviceProtection: string;
  TechSupport: string;
  StreamingTV: string;
  StreamingMovies: string;
  Contract: string;
  PaperlessBilling: string;
  PaymentMethod: string;
  MonthlyCharges: number;
  TotalCharges: number;
}

export interface ScoredRow extends CustomerProfile {
  customerID: string;
  Churn: string | null;
  probability: number;
  probability_pct: number;
  risk_level: RiskLevel;
  predicted_churn: boolean;
  revenue_at_risk: number;
}

export interface RiskBreakdownItem {
  risk_level: RiskLevel;
  label: string;
  count: number;
  share: number;
  revenue_at_risk: number;
}

export interface SegmentStat {
  label: string;
  total: number;
  avg_probability: number;
  high_risk_count: number;
  actual_churn_count: number | null;
  actual_churn_rate: number | null;
}

export interface InsightItem {
  id: string;
  title: string;
  description: string;
  metric_value: string;
  filter_hint: Record<string, string>;
}

export interface DatasetSummary {
  total_customers: number;
  has_actual_churn: boolean;
  actual_churn_count: number | null;
  actual_churn_rate: number | null;
  predicted_churn_count: number;
  predicted_churn_rate: number;
  avg_predicted_probability: number;
  high_risk_count: number;
  medium_risk_count: number;
  low_risk_count: number;
  total_monthly_revenue: number;
  monthly_revenue_at_risk: number;
  classification_threshold: number;
  is_synthetic: boolean;
  source_name: string;
  has_dates: boolean;
  risk_breakdown: RiskBreakdownItem[];
  by_tenure: SegmentStat[];
  by_contract: SegmentStat[];
  by_payment_method: SegmentStat[];
  insights: InsightItem[];
}

export interface RowError {
  row: number;
  customerID: string | null;
  column: string | null;
  message: string;
}

export interface QualityReport {
  total_rows_received: number;
  valid_rows_scored: number;
  skipped_rows: number;
  duplicate_rows: number;
  blank_total_charges_fixed: number;
  missing_values_by_column: Record<string, number>;
  unknown_categories_by_column: Record<string, string[]>;
  has_churn_column: boolean;
  churn_count: number | null;
  churn_rate: number | null;
  required_columns_present: string[];
  missing_columns: string[];
  extra_columns: string[];
  leakage_columns_excluded: string[];
  warnings: string[];
}

export interface BatchScoreResponse {
  rows: ScoredRow[];
  summary: DatasetSummary;
  quality: QualityReport;
  errors: RowError[];
}

export interface SampleProfileDef {
  id: string;
  name: string;
  expected_risk: RiskLevel;
  description: string;
  profile: CustomerProfile;
  verified_probability: number;
  verified_risk_level: RiskLevel;
}

export interface FeatureGroupDef {
  id: string;
  title: string;
  description: string;
  fields: string[];
}

export interface RiskBandDef {
  key: RiskLevel;
  label: string;
  min: number;
  max: number;
  description: string;
}

export interface SchemaResponse {
  app_name: string;
  version: string;
  dataset: {
    source_name: string;
    source_url: string;
    is_synthetic: boolean;
    has_dates: boolean;
  };
  limits: {
    max_upload_bytes: number;
    max_upload_mb: number;
    max_rows: number;
  };
  id_column: string;
  target_column: string;
  numeric_features: string[];
  categorical_features: string[];
  feature_columns: string[];
  expected_upload_columns: string[];
  feature_labels: Record<string, string>;
  feature_groups: FeatureGroupDef[];
  allowed_categories: Record<string, string[]>;
  numeric_constraints: Record<string, { min: number; max: number }>;
  internet_addon_columns: string[];
  risk_bands: RiskBandDef[];
  classification_threshold: number;
  sample_profiles: SampleProfileDef[];
}

export interface CurvePoint {
  x: number;
  y: number;
  threshold?: number;
}

export interface CalibrationPoint {
  predicted: number;
  actual: number;
}

export interface ThresholdSweepPoint {
  threshold: number;
  precision: number;
  recall: number;
  f1: number;
  accuracy: number;
  flagged_count: number;
  flagged_pct: number;
  tp: number;
  fp: number;
  fn: number;
  tn: number;
}

export interface GlobalImportanceItem {
  feature: string;
  label: string;
  mean_abs_shap: number;
  strength: string;
  relative_importance: number;
}

export interface ModelResponse {
  model_name: string;
  random_seed: number;
  test_size: number;
  cv_folds: number;
  train_rows: number;
  test_rows: number;
  best_C: number;
  cv_best_roc_auc: number;
  cv_results: { C: number; mean_roc_auc: number; std_roc_auc: number }[];
  class_weighting: string;
  selected_threshold: number;
  threshold_selection_method: string;
  oof_f1_at_threshold: number;
  test_metrics: {
    accuracy: number;
    precision: number;
    recall: number;
    f1: number;
    roc_auc: number;
    pr_auc: number;
    brier_score: number;
  };
  test_metrics_at_050: {
    accuracy: number;
    precision: number;
    recall: number;
    f1: number;
  };
  confusion_matrix: { tn: number; fp: number; fn: number; tp: number };
  baseline_dummy: {
    strategy: string;
    accuracy: number;
    precision: number;
    recall: number;
    f1: number;
    roc_auc: number;
    pr_auc: number;
    brier_score: number;
  };
  curves: {
    roc: CurvePoint[];
    pr: CurvePoint[];
    calibration: CalibrationPoint[];
  };
  threshold_sweep: ThresholdSweepPoint[];
  metric_explanations: Record<string, string>;
  limitations: string[];
  shap_verification: {
    samples_checked: number;
    expected_base_value: number;
    max_abs_error: number;
    tolerance: number;
    verified: boolean;
  };
  global_importance: GlobalImportanceItem[];
  top_driver_summary: string[];
  risk_bands: RiskBandDef[];
  data_report: Record<string, unknown>;
}
