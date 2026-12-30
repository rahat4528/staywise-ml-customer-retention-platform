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
  similar_customers?: SimilarCustomersInfo | null;
  confidence_range?: ConfidenceRangeInfo | null;
  unfamiliar_warning?: UnfamiliarWarningInfo | null;
}

export interface SimilarCustomerItem {
  customerID: string;
  distance: number;
  similarity_score: number;
  churned: boolean;
  tenure: number;
  MonthlyCharges: number;
  Contract: string;
  InternetService: string;
  PaymentMethod: string;
}

export interface SimilarCustomersInfo {
  k: number;
  churned_count: number;
  stayed_count: number;
  churn_share_pct: number;
  avg_distance: number;
  neighbors: SimilarCustomerItem[];
  summary: string;
}

export interface ConfidenceRangeInfo {
  n_models: number;
  point_probability_pct: number;
  low_pct: number;
  high_pct: number;
  width_pts: number;
  low_risk_level: RiskLevel;
  high_risk_level: RiskLevel;
  point_risk_level: RiskLevel;
  is_borderline: boolean;
  crossed_boundaries: string[];
  explanation: string;
}

export interface UnfamiliarWarningInfo {
  is_unfamiliar: boolean;
  severity: "normal" | "watch" | "high";
  neighbor_distance: number;
  distance_limit_p95: number;
  distance_limit_p99: number;
  unknown_categories_count: number;
  unusual_numbers: string[];
  reasons: string[];
  summary: string;
}

export interface SmallestChangeResult {
  found: boolean;
  already_low: boolean;
  original_probability_pct: number;
  original_risk_level: RiskLevel;
  new_probability_pct: number | null;
  new_risk_level: RiskLevel | null;
  probability_drop_pts: number;
  changes: {
    feature: string;
    label: string;
    from_value: string;
    to_value: string;
    price_delta: number;
  }[];
  estimated_monthly_bill: number;
  message: string;
  immutable_fields: string[];
}

export interface BudgetOptimizeResponse {
  assumptions: {
    budget: number;
    offer_cost: number;
    success_rate: number;
    months_kept: number;
    min_risk_level: string;
  };
  selected_count: number;
  eligible_positive_count: number;
  total_spend: number;
  remaining_budget: number;
  expected_revenue_saved: number;
  expected_net_gain: number;
  roi_ratio: number;
  selected_customers: {
    customerID: string;
    risk_level: RiskLevel;
    probability_pct: number;
    Contract: string;
    MonthlyCharges: number;
    offer_cost: number;
    expected_saved: number;
    expected_net_gain: number;
  }[];
  curve: { customers: number; spend: number; cumulative_net_gain: number }[];
  disclaimer: string;
}

export interface CampaignSplitResponse {
  total_assigned: number;
  offer_count: number;
  control_count: number;
  offer_avg_risk_pct: number;
  control_avg_risk_pct: number;
  risk_balance_diff_pts: number;
  seed: number;
  rows: {
    customerID: string;
    risk_level: RiskLevel;
    probability_pct: number;
    MonthlyCharges: number;
    Contract: string;
    group: string;
    outcome_churned: string;
  }[];
  note: string;
}

export interface CampaignAnalyzeResponse {
  is_synthetic_demo: boolean;
  offer: { n: number; churned: number; churn_rate_pct: number };
  control: { n: number; churned: number; churn_rate_pct: number };
  difference_pts: number;
  ci_95_low_pts: number;
  ci_95_high_pts: number;
  p_value: number;
  statistically_significant: boolean;
  small_sample_warning: boolean;
  verdict: string;
  warning_text: string | null;
}

export interface ClustersResponse {
  best_k: number;
  silhouette_score: number;
  silhouette_scores: { k: number; silhouette: number }[];
  total_clustered: number;
  min_risk_level: string;
  groups: {
    cluster_id: number;
    name: string;
    size: number;
    share_pct: number;
    avg_risk_pct: number;
    monthly_revenue_at_risk: number;
    top_reasons: { feature: string; label: string; mean_shap: number }[];
    suggested_action: string;
    sample_customer_ids: string[];
  }[];
  note: string;
}

export interface SurvivalSummaryRow {
  group: string;
  count: number;
  churned: number;
  retention_12m_pct: number;
  retention_24m_pct: number;
  median_months: number | null;
}

export interface SurvivalResponse {
  by_contract: { summary: SurvivalSummaryRow[]; curves: Record<string, number>[] };
  by_payment_method: { summary: SurvivalSummaryRow[]; curves: Record<string, number>[] };
  timeline_months: number[];
  limitation: string;
}

export interface DriftResponse {
  rows_checked: number;
  min_rows_required: number;
  insufficient_rows: boolean;
  changed_count: number;
  watch_count: number;
  stable_count: number;
  overall_status: "insufficient_data" | "stable" | "watch" | "changed";
  thresholds: { stable: string; watch: string; changed: string };
  columns: {
    column: string;
    label: string;
    type: string;
    psi: number;
    status: "stable" | "watch" | "changed";
  }[];
  note: string;
}

export interface FairnessAuditResponse {
  audits: Record<
    string,
    {
      title: string;
      groups: {
        group: string;
        size: number;
        recall_pct: number;
        false_alarm_pct: number;
        precision_pct: number;
        flagged_pct: number;
      }[];
      recall_gap_pts: number;
      false_alarm_gap_pts: number;
      precision_gap_pts: number;
    }
  >;
  note: string;
}

export interface ScenarioResponse {
  is_simulation: boolean;
  matched_customers: number;
  expected_adopters: number;
  change?: {
    feature: string;
    label: string;
    value: string;
    adoption_rate_pct: number;
    price_delta: number;
  };
  before: { avg_risk_pct: number; high_risk_count: number; monthly_revenue_at_risk: number };
  after: { avg_risk_pct: number; high_risk_count: number; monthly_revenue_at_risk: number };
  delta: { avg_risk_pts: number; high_risk_count: number; monthly_revenue_at_risk: number };
  disclaimer: string;
}

export interface MapperSuggestResponse {
  source_columns: string[];
  required_targets: string[];
  optional_targets: string[];
  suggested_column_map: Record<string, string | null>;
  suggested_value_map: Record<string, Record<string, string>>;
  row_count: number;
  preview: Record<string, string>[];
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
