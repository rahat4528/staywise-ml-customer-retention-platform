"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FlaskConical,
  Lightbulb,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { predictCustomer } from "@/lib/api";
import { useDataset } from "@/lib/dataset-context";
import type { CustomerProfile, PredictResponse } from "@/lib/types";
import { formatCurrency, validateImpossibleCombos } from "@/lib/utils";
import {
  ErrorPanel,
  GlassCard,
  HowToRead,
  LoadingPanel,
  RiskBadge,
  RiskGauge,
} from "@/components/GlassUI";
import { FactorChart } from "@/components/FactorChart";
import {
  ConfidenceAndOodBadges,
  SimilarCustomersCard,
  SmallestChangeCard,
} from "@/components/PredictInsights";

function PredictContent() {
  const searchParams = useSearchParams();
  const customerIdParam = searchParams.get("customer");

  const { schema, rows, loading, wakingUp, error, isOffline, reload } = useDataset();

  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [baselineProfile, setBaselineProfile] = useState<CustomerProfile | null>(null);
  const [baselineResult, setBaselineResult] = useState<PredictResponse | null>(null);
  const [result, setResult] = useState<PredictResponse | null>(null);
  const [predicting, setPredicting] = useState(false);
  const [predictError, setPredictError] = useState<string | null>(null);
  const [showMath, setShowMath] = useState(false);
  const [activeProfileId, setActiveProfileId] = useState<string>("medium");
  const [initializedKey, setInitializedKey] = useState<string | null>(null);

  const runPrediction = useCallback(
    async (prof: CustomerProfile, saveAsBaseline = false) => {
      if (!schema) return;
      const comboErrs = validateImpossibleCombos(
        prof,
        schema.internet_addon_columns,
        schema.feature_labels
      );
      if (comboErrs.length > 0) {
        setPredictError(comboErrs[0]);
        return;
      }

      setPredicting(true);
      setPredictError(null);
      try {
        const res = await predictCustomer(prof);
        setResult(res);
        if (saveAsBaseline) {
          setBaselineProfile({ ...prof });
          setBaselineResult(res);
        }
      } catch (err) {
        setPredictError(err instanceof Error ? err.message : "Prediction failed.");
      } finally {
        setPredicting(false);
      }
    },
    [schema]
  );

  // Initialize from ?customer=<id> or default to Medium sample profile asynchronously
  useEffect(() => {
    if (!schema) return;
    const key = customerIdParam ?? "__default__";
    if (initializedKey === key) return;

    let initialProf: CustomerProfile | null = null;
    let initialId = "medium";

    if (customerIdParam && rows.length > 0) {
      const found = rows.find((r) => r.customerID === customerIdParam);
      if (found) {
        initialProf = {
          customerID: found.customerID,
          gender: found.gender,
          SeniorCitizen: found.SeniorCitizen,
          Partner: found.Partner,
          Dependents: found.Dependents,
          tenure: found.tenure,
          PhoneService: found.PhoneService,
          MultipleLines: found.MultipleLines,
          InternetService: found.InternetService,
          OnlineSecurity: found.OnlineSecurity,
          OnlineBackup: found.OnlineBackup,
          DeviceProtection: found.DeviceProtection,
          TechSupport: found.TechSupport,
          StreamingTV: found.StreamingTV,
          StreamingMovies: found.StreamingMovies,
          Contract: found.Contract,
          PaperlessBilling: found.PaperlessBilling,
          PaymentMethod: found.PaymentMethod,
          MonthlyCharges: found.MonthlyCharges,
          TotalCharges: found.TotalCharges,
        };
        initialId = "custom";
      }
    }

    if (!initialProf) {
      const medium =
        schema.sample_profiles.find((p) => p.id === "medium") ??
        schema.sample_profiles[0];
      if (medium) {
        initialProf = { ...medium.profile };
        initialId = medium.id;
      }
    }

    if (!initialProf) return;
    const chosen = initialProf;
    let active = true;

    predictCustomer(chosen)
      .then((res) => {
        if (!active) return;
        setProfile(chosen);
        setActiveProfileId(initialId);
        setBaselineProfile({ ...chosen });
        setBaselineResult(res);
        setResult(res);
        setPredictError(null);
        setInitializedKey(key);
      })
      .catch((err) => {
        if (!active) return;
        setProfile(chosen);
        setActiveProfileId(initialId);
        setPredictError(err instanceof Error ? err.message : "Prediction failed.");
        setInitializedKey(key);
      });

    return () => {
      active = false;
    };
  }, [schema, rows, customerIdParam, initializedKey]);

  if (loading) return <LoadingPanel wakingUp={wakingUp} />;
  if (error || !schema || !profile) {
    return (
      <ErrorPanel
        message={error ?? "Could not load prediction schema."}
        isOffline={isOffline}
        onRetry={() => void reload()}
      />
    );
  }

  const comboErrors = validateImpossibleCombos(
    profile,
    schema.internet_addon_columns,
    schema.feature_labels
  );

  const updateField = (key: keyof CustomerProfile, value: string | number) => {
    setProfile((prev) => {
      if (!prev) return prev;
      const next: CustomerProfile = { ...prev, [key]: value };

      // Keep dependent fields sensible when user toggles core service off/on
      if (key === "InternetService") {
        if (value === "No") {
          for (const col of schema.internet_addon_columns) {
            (next as unknown as Record<string, string | number>)[col] = "No internet service";
          }
        } else {
          for (const col of schema.internet_addon_columns) {
            if ((next as unknown as Record<string, string | number>)[col] === "No internet service") {
              (next as unknown as Record<string, string | number>)[col] = "No";
            }
          }
        }
      }
      if (key === "PhoneService") {
        if (value === "No") {
          next.MultipleLines = "No phone service";
        } else if (next.MultipleLines === "No phone service") {
          next.MultipleLines = "No";
        }
      }
      return next;
    });
  };

  const applySample = (id: string) => {
    const found = schema.sample_profiles.find((p) => p.id === id);
    if (!found) return;
    const prof = { ...found.profile };
    setProfile(prof);
    setActiveProfileId(id);
    void runPrediction(prof, true);
  };

  const deltaPct =
    result && baselineResult
      ? Number((result.probability_pct - baselineResult.probability_pct).toFixed(1))
      : null;

  const isModified =
    baselineProfile !== null &&
    JSON.stringify({ ...profile, customerID: undefined }) !==
      JSON.stringify({ ...baselineProfile, customerID: undefined });

  const selectStyleLabel = (field: string) => schema.feature_labels[field] || field;

  return (
    <div className="sw-fade-in space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-3xl font-bold tracking-tight" style={{ color: "var(--sw-ink)" }}>
            Predict &amp; Explain
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed" style={{ color: "var(--sw-ink-secondary)" }}>
            Score an individual customer, see which factors push risk up or down, and test “what-if” retention changes side by side.
          </p>
        </div>

        {/* 3 Sample Profiles */}
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Sample customer profiles">
          {schema.sample_profiles.map((sp) => {
            const active = activeProfileId === sp.id;
            return (
              <button
                key={sp.id}
                type="button"
                onClick={() => applySample(sp.id)}
                className="inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-semibold cursor-pointer transition-colors"
                style={{
                  background: active ? "var(--sw-accent)" : "var(--sw-glass-bg-strong)",
                  borderColor: active ? "var(--sw-accent)" : "var(--sw-input-border)",
                  color: active ? "var(--sw-accent-ink)" : "var(--sw-ink)",
                }}
              >
                <span>{sp.expected_risk} profile</span>
                <span className="opacity-75">
                  ({(sp.verified_probability * 100).toFixed(0)}%)
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <HowToRead
        points={[
          "Pick a sample profile (Low, Medium, or High risk) or adjust any form field to predict a customer's churn chance.",
          "To try a What-If scenario: tweak options like switching Contract to One year or adding Tech support, then click Predict & Compare.",
          "Impossible combinations (like No internet with Online security turned On) are automatically blocked.",
          "Explanation bars show SHAP log-odds impact (not percentage points) and represent historical patterns, not proven causes.",
        ]}
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left Form Column */}
        <div className="space-y-5 xl:col-span-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runPrediction(profile, false);
            }}
            className="space-y-4"
          >
            {schema.feature_groups.map((group) => (
              <GlassCard key={group.id} className="p-5">
                <h2 className="text-base font-bold" style={{ color: "var(--sw-ink)" }}>
                  {group.title}
                </h2>
                <p className="mt-0.5 text-xs" style={{ color: "var(--sw-ink-muted)" }}>
                  {group.description}
                </p>

                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {group.fields.map((field) => {
                    const isNum = schema.numeric_features.includes(field);
                    const inputId = `field-${field}`;
                    const value = profile[field as keyof CustomerProfile];

                    if (isNum) {
                      const constraints = schema.numeric_constraints[field] ?? {
                        min: 0,
                        max: 10000,
                      };
                      return (
                        <div key={field}>
                          <label
                            htmlFor={inputId}
                            className="mb-1.5 block text-xs font-semibold"
                            style={{ color: "var(--sw-ink-secondary)" }}
                          >
                            {selectStyleLabel(field)}
                          </label>
                          <input
                            id={inputId}
                            type="number"
                            step={field === "tenure" ? "1" : "0.01"}
                            min={constraints.min}
                            max={constraints.max}
                            value={value ?? 0}
                            onChange={(e) =>
                              updateField(
                                field as keyof CustomerProfile,
                                Number(e.target.value)
                              )
                            }
                            className="sw-input tabular-nums"
                            required
                          />
                        </div>
                      );
                    }

                    const options = schema.allowed_categories[field] ?? [];
                    return (
                      <div key={field}>
                        <label
                          htmlFor={inputId}
                          className="mb-1.5 block text-xs font-semibold"
                          style={{ color: "var(--sw-ink-secondary)" }}
                        >
                          {selectStyleLabel(field)}
                        </label>
                        <select
                          id={inputId}
                          value={String(value ?? "")}
                          onChange={(e) =>
                            updateField(
                              field as keyof CustomerProfile,
                              e.target.value
                            )
                          }
                          className="sw-input"
                        >
                          {options.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>
              </GlassCard>
            ))}

            {comboErrors.length > 0 ? (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm"
                style={{
                  background: "var(--sw-high-bg)",
                  borderColor: "var(--sw-high-border)",
                  color: "var(--sw-high)",
                }}
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{comboErrors[0]}</span>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={predicting || comboErrors.length > 0}
                className="sw-btn-primary inline-flex items-center gap-2 px-6 py-3 text-sm cursor-pointer"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                {predicting
                  ? "Predicting…"
                  : isModified
                  ? "Predict & Compare (What-If)"
                  : "Predict & Explain"}
              </button>

              {baselineProfile && isModified ? (
                <button
                  type="button"
                  onClick={() => {
                    setProfile({ ...baselineProfile });
                    setResult(baselineResult);
                  }}
                  className="sw-btn-secondary inline-flex items-center gap-2 px-4 py-3 text-sm cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  Revert to baseline
                </button>
              ) : null}

              {result ? (
                <button
                  type="button"
                  onClick={() => {
                    setBaselineProfile({ ...profile });
                    setBaselineResult(result);
                  }}
                  className="sw-btn-secondary inline-flex items-center gap-2 px-4 py-3 text-sm cursor-pointer"
                >
                  <FlaskConical className="h-4 w-4" aria-hidden="true" />
                  Save as baseline
                </button>
              ) : null}
            </div>
          </form>
        </div>

        {/* Right Results Column */}
        <div className="space-y-5 xl:col-span-6">
          {predictError ? (
            <ErrorPanel message={predictError} />
          ) : !result ? (
            <LoadingPanel message="Scoring customer profile..." />
          ) : (
            <>
              {/* Score & Gauge Card */}
              <GlassCard strong className="p-6">
                <div className="flex flex-col items-center gap-5 sm:flex-row">
                  <RiskGauge
                    probabilityPct={result.probability_pct}
                    riskLevel={result.risk_level}
                  />
                  <div className="flex-1 space-y-2.5 text-center sm:text-left">
                    <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                      <RiskBadge level={result.risk_level} />
                      <span
                        className="rounded-full px-2.5 py-1 text-xs font-medium"
                        style={{ background: "var(--sw-accent-soft)", color: "var(--sw-ink-secondary)" }}
                      >
                        {formatCurrency(result.monthly_revenue_at_risk, 2)}/mo at risk
                      </span>
                    </div>
                    <p className="text-sm leading-relaxed" style={{ color: "var(--sw-ink)" }}>
                      {result.plain_english_summary}
                    </p>
                    <p className="text-xs" style={{ color: "var(--sw-ink-muted)" }}>
                      Yes/no model flag (threshold {(result.classification_threshold * 100).toFixed(1)}%):{" "}
                      <strong>{result.predicted_churn ? "Flagged likely to leave" : "Predicted likely to stay"}</strong>.
                    </p>
                  </div>
                </div>

                {/* What-If Before / After Comparison */}
                {baselineResult && (deltaPct !== null && Math.abs(deltaPct) >= 0.1) ? (
                  <div
                    className="mt-5 rounded-2xl border p-4"
                    style={{
                      background: "var(--sw-accent-soft)",
                      borderColor: "var(--sw-glass-border-outer)",
                    }}
                  >
                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide" style={{ color: "var(--sw-accent)" }}>
                      <FlaskConical className="h-4 w-4" aria-hidden="true" />
                      What-If Comparison
                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-[11px]" style={{ color: "var(--sw-ink-muted)" }}>
                          Before (Baseline)
                        </p>
                        <p className="text-xl font-bold tabular-nums" style={{ color: "var(--sw-ink)" }}>
                          {baselineResult.probability_pct.toFixed(1)}%{" "}
                          <span className="text-xs font-medium">({baselineResult.risk_level})</span>
                        </p>
                      </div>
                      <ArrowRight className="h-5 w-5" style={{ color: "var(--sw-ink-muted)" }} aria-hidden="true" />
                      <div>
                        <p className="text-[11px]" style={{ color: "var(--sw-ink-muted)" }}>
                          After (What-If)
                        </p>
                        <p className="text-xl font-bold tabular-nums" style={{ color: "var(--sw-ink)" }}>
                          {result.probability_pct.toFixed(1)}%{" "}
                          <span className="text-xs font-medium">({result.risk_level})</span>
                        </p>
                      </div>
                      <span
                        className="rounded-full px-3 py-1.5 text-sm font-bold tabular-nums"
                        style={{
                          background: deltaPct < 0 ? "var(--sw-low-bg)" : "var(--sw-high-bg)",
                          color: deltaPct < 0 ? "var(--sw-low)" : "var(--sw-high)",
                        }}
                      >
                        {deltaPct > 0 ? "+" : ""}
                        {deltaPct.toFixed(1)} pts
                      </span>
                    </div>
                  </div>
                ) : null}

                {/* #7 Score Confidence Range & #8 Unfamiliar Customer Warning */}
                <div className="mt-5">
                  <ConfidenceAndOodBadges prediction={result} />
                </div>
              </GlassCard>

              {/* #2 Smallest-Change Finder */}
              <SmallestChangeCard
                profile={profile}
                onApplyChanges={(next) => {
                  setProfile(next);
                  void runPrediction(next, false);
                }}
              />

              {/* #5 Similar-Customer Evidence */}
              <SimilarCustomersCard prediction={result} />

              {/* SHAP Factor Breakdown */}
              <GlassCard className="p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold" style={{ color: "var(--sw-ink)" }}>
                      What Is Driving This Prediction?
                    </h2>
                    <p className="text-xs" style={{ color: "var(--sw-ink-muted)" }}>
                      Top 10 grouped SHAP drivers ranked by strength.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowMath((m) => !m)}
                    className="text-xs font-semibold cursor-pointer"
                    style={{ color: "var(--sw-accent)" }}
                  >
                    {showMath ? "Hide math check" : "Verify SHAP math"}
                  </button>
                </div>

                {showMath ? (
                  <div className="glass-subcard mb-3 p-3 text-xs space-y-1">
                    <p className="flex items-center gap-1.5 font-semibold" style={{ color: "var(--sw-low)" }}>
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Additivity {result.log_odds_check.verified ? "verified" : "warning"} (error{" "}
                      {result.log_odds_check.abs_error.toExponential(2)})
                    </p>
                    <p className="tabular-nums" style={{ color: "var(--sw-ink-secondary)" }}>
                      Base value ({result.log_odds_check.base_value.toFixed(4)}) + sum of SHAP values (
                      {result.log_odds_check.shap_sum.toFixed(4)}) ={" "}
                      <strong>{result.log_odds_check.reconstructed_log_odds.toFixed(4)}</strong> (model log-odds:{" "}
                      <strong>{result.log_odds_check.model_log_odds.toFixed(4)}</strong>).
                    </p>
                  </div>
                ) : null}

                <FactorChart factors={result.factors} maxItems={10} />

                <p
                  className="mt-3 rounded-2xl border px-3.5 py-2.5 text-xs leading-relaxed"
                  style={{
                    background: "var(--sw-accent-soft)",
                    borderColor: "var(--sw-glass-border-outer)",
                    color: "var(--sw-ink-secondary)",
                  }}
                >
                  {result.pattern_disclaimer}
                </p>
              </GlassCard>

              {/* Suggested Retention Actions */}
              <GlassCard className="p-5">
                <div className="flex items-center gap-2">
                  <Lightbulb className="h-5 w-5" style={{ color: "var(--sw-med)" }} aria-hidden="true" />
                  <h2 className="text-base font-bold" style={{ color: "var(--sw-ink)" }}>
                    Suggested Retention Actions
                  </h2>
                </div>
                <p className="mt-0.5 text-xs" style={{ color: "var(--sw-ink-muted)" }}>
                  Tied directly to the top factors raising risk for this customer — treat them as ideas to test, not guaranteed fixes.
                </p>

                <div className="mt-4 space-y-3">
                  {result.suggestions.map((s) => (
                    <div key={`${s.feature}-${s.title}`} className="glass-subcard p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold" style={{ color: "var(--sw-ink)" }}>
                          {s.title}
                        </p>
                        <span
                          className="rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
                          style={{
                            background: "var(--sw-med-bg)",
                            borderColor: "var(--sw-med-border)",
                            color: "var(--sw-med)",
                          }}
                        >
                          {s.tag}
                        </span>
                      </div>
                      <p className="mt-1 text-xs" style={{ color: "var(--sw-ink-muted)" }}>
                        Linked factor: <strong>{s.feature_label}</strong>
                      </p>
                      <p className="mt-1.5 text-xs leading-relaxed" style={{ color: "var(--sw-ink-secondary)" }}>
                        {s.action}
                      </p>
                    </div>
                  ))}
                </div>
              </GlassCard>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function PredictPage() {
  return (
    <Suspense fallback={<LoadingPanel message="Loading Predict & Explain..." />}>
      <PredictContent />
    </Suspense>
  );
}
