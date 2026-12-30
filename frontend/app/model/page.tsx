"use client";

import React, { useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Sliders } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useDataset } from "@/lib/dataset-context";
import { formatNumber } from "@/lib/utils";
import {
  ErrorPanel,
  GlassCard,
  HowToRead,
  LoadingPanel,
} from "@/components/GlassUI";
import { ChurnTimingAndFairnessCards } from "@/components/ModelAdvancedCards";

export default function ModelPage() {
  const { modelInfo, loading, wakingUp, error, isOffline, reload } = useDataset();
  const [sliderThreshold, setSliderThreshold] = useState<number | null>(null);

  const activeThreshold = useMemo(() => {
    if (sliderThreshold !== null) return sliderThreshold;
    return modelInfo?.selected_threshold ?? 0.3;
  }, [sliderThreshold, modelInfo]);

  const sweepPoint = useMemo(() => {
    if (!modelInfo?.threshold_sweep?.length) return null;
    return modelInfo.threshold_sweep.reduce((best, curr) =>
      Math.abs(curr.threshold - activeThreshold) <
      Math.abs(best.threshold - activeThreshold)
        ? curr
        : best
    );
  }, [modelInfo, activeThreshold]);

  if (loading) return <LoadingPanel wakingUp={wakingUp} />;
  if (error || !modelInfo) {
    return (
      <ErrorPanel
        message={error ?? "Model evaluation data is unavailable."}
        isOffline={isOffline}
        onRetry={() => void reload()}
      />
    );
  }

  const tm = modelInfo.test_metrics;
  const ex = modelInfo.metric_explanations;
  const base = modelInfo.baseline_dummy;
  const cm = modelInfo.confusion_matrix;

  const metricCards = [
    { key: "roc_auc", label: "ROC-AUC", val: tm.roc_auc.toFixed(3), desc: ex.roc_auc },
    { key: "pr_auc", label: "PR-AUC", val: tm.pr_auc.toFixed(3), desc: ex.pr_auc },
    { key: "precision", label: "Precision", val: `${(tm.precision * 100).toFixed(1)}%`, desc: ex.precision },
    { key: "recall", label: "Recall", val: `${(tm.recall * 100).toFixed(1)}%`, desc: ex.recall },
    { key: "f1", label: "F1 Score", val: tm.f1.toFixed(3), desc: ex.f1 },
    { key: "accuracy", label: "Accuracy", val: `${(tm.accuracy * 100).toFixed(1)}%`, desc: ex.accuracy },
    { key: "brier_score", label: "Brier Score", val: tm.brier_score.toFixed(3), desc: ex.brier_score },
  ];

  const rocData = modelInfo.curves.roc.map((p) => ({
    fpr: Number((p.x * 100).toFixed(1)),
    tpr: Number((p.y * 100).toFixed(1)),
    random: Number((p.x * 100).toFixed(1)),
  }));

  const prData = modelInfo.curves.pr.map((p) => ({
    recall: Number((p.x * 100).toFixed(1)),
    precision: Number((p.y * 100).toFixed(1)),
  }));

  const calData = modelInfo.curves.calibration.map((p) => ({
    predicted: Number((p.predicted * 100).toFixed(1)),
    actual: Number((p.actual * 100).toFixed(1)),
  }));

  const globalImp = modelInfo.global_importance.slice(0, 12).map((g) => ({
    label: g.label.replace(" add-on", ""),
    score: g.mean_abs_shap,
    strength: g.strength,
  }));

  return (
    <div className="sw-fade-in space-y-6">
      {/* Header */}
      <div>
        <span
          className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold"
          style={{
            background: "var(--sw-low-bg)",
            borderColor: "var(--sw-low-border)",
            color: "var(--sw-low)",
          }}
        >
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          SHAP additivity verified (max error {modelInfo.shap_verification.max_abs_error.toExponential(2)})
        </span>
        <h1 className="mt-3 text-3xl font-bold tracking-tight" style={{ color: "var(--sw-ink)" }}>
          Model Performance &amp; Transparency
        </h1>
        <p className="mt-1.5 max-w-3xl text-sm leading-relaxed" style={{ color: "var(--sw-ink-secondary)" }}>
          Trained with one scikit-learn Pipeline (median/most-frequent imputing, scaling, unknown-safe one-hot encoding, and Logistic Regression with <strong>no class weighting</strong> so probabilities stay realistic). Evaluated on a held-out 20% stratified test split ({formatNumber(modelInfo.test_rows)} customers, seed {modelInfo.random_seed}).
        </p>
      </div>

      <HowToRead
        points={[
          "Every metric below includes a plain-English one-line definition so no ML background is required.",
          "The yes/no classification threshold was picked strictly from out-of-fold training predictions (never peeking at the test set).",
          "Use the Threshold Explorer slider to see the trade-off between catching more leavers (Recall) and fewer false alarms (Precision).",
          "Risk bands (Low <30%, Medium 30–59%, High ≥60%) are kept separate from the yes/no decision threshold.",
        ]}
      />

      {/* Metrics Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {metricCards.map((m) => (
          <GlassCard key={m.key} className="p-5">
            <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--sw-ink-muted)" }}>
              {m.label}
            </p>
            <p className="mt-2 text-3xl font-bold tabular-nums" style={{ color: "var(--sw-ink)" }}>
              {m.val}
            </p>
            <p className="mt-2 text-xs leading-relaxed" style={{ color: "var(--sw-ink-secondary)" }}>
              {m.desc}
            </p>
          </GlassCard>
        ))}

        <GlassCard className="p-5">
          <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--sw-ink-muted)" }}>
            Chosen Threshold
          </p>
          <p className="mt-2 text-3xl font-bold tabular-nums" style={{ color: "var(--sw-accent)" }}>
            {(modelInfo.selected_threshold * 100).toFixed(1)}%
          </p>
          <p className="mt-2 text-xs leading-relaxed" style={{ color: "var(--sw-ink-secondary)" }}>
            {modelInfo.threshold_selection_method}. Best C = {modelInfo.best_C} (5-fold CV AUC {modelInfo.cv_best_roc_auc.toFixed(3)}).
          </p>
        </GlassCard>
      </div>

      {/* Interactive Threshold Explorer Slider */}
      <GlassCard strong className="p-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold" style={{ color: "var(--sw-ink)" }}>
              <Sliders className="h-4 w-4" style={{ color: "var(--sw-accent)" }} aria-hidden="true" />
              Threshold Explorer (Test Set Simulation)
            </h2>
            <p className="mt-0.5 text-xs" style={{ color: "var(--sw-ink-muted)" }}>
              Drag the slider to explore how changing the yes/no flag cutoff affects precision, recall, and workload.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSliderThreshold(modelInfo.selected_threshold)}
            className="sw-btn-secondary px-3.5 py-1.5 text-xs cursor-pointer"
          >
            Reset to optimal ({(modelInfo.selected_threshold * 100).toFixed(1)}%)
          </button>
        </div>

        <div className="mt-5">
          <div className="flex items-center justify-between text-xs font-semibold">
            <label htmlFor="threshold-slider" style={{ color: "var(--sw-ink-secondary)" }}>
              Alert cutoff threshold
            </label>
            <span className="text-lg font-bold tabular-nums" style={{ color: "var(--sw-accent)" }}>
              {((sweepPoint?.threshold ?? activeThreshold) * 100).toFixed(0)}%
            </span>
          </div>
          <input
            id="threshold-slider"
            type="range"
            min={0.1}
            max={0.9}
            step={0.02}
            value={sweepPoint?.threshold ?? activeThreshold}
            onChange={(e) => setSliderThreshold(Number(e.target.value))}
            className="sw-slider mt-2 w-full"
          />
          <div className="mt-1 flex justify-between text-[11px]" style={{ color: "var(--sw-ink-muted)" }}>
            <span>10% (flag more, catch more)</span>
            <span>50% (balanced)</span>
            <span>90% (flag fewer, higher certainty)</span>
          </div>
        </div>

        {sweepPoint ? (
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="glass-subcard p-3.5 text-center">
              <p className="text-[11px]" style={{ color: "var(--sw-ink-muted)" }}>Precision</p>
              <p className="mt-1 text-xl font-bold tabular-nums" style={{ color: "var(--sw-ink)" }}>
                {(sweepPoint.precision * 100).toFixed(1)}%
              </p>
            </div>
            <div className="glass-subcard p-3.5 text-center">
              <p className="text-[11px]" style={{ color: "var(--sw-ink-muted)" }}>Recall</p>
              <p className="mt-1 text-xl font-bold tabular-nums" style={{ color: "var(--sw-ink)" }}>
                {(sweepPoint.recall * 100).toFixed(1)}%
              </p>
            </div>
            <div className="glass-subcard p-3.5 text-center">
              <p className="text-[11px]" style={{ color: "var(--sw-ink-muted)" }}>F1 Score</p>
              <p className="mt-1 text-xl font-bold tabular-nums" style={{ color: "var(--sw-accent)" }}>
                {sweepPoint.f1.toFixed(3)}
              </p>
            </div>
            <div className="glass-subcard p-3.5 text-center">
              <p className="text-[11px]" style={{ color: "var(--sw-ink-muted)" }}>Customers flagged</p>
              <p className="mt-1 text-xl font-bold tabular-nums" style={{ color: "var(--sw-ink)" }}>
                {formatNumber(sweepPoint.flagged_count)}{" "}
                <span className="text-xs font-normal" style={{ color: "var(--sw-ink-muted)" }}>
                  ({(sweepPoint.flagged_pct * 100).toFixed(0)}%)
                </span>
              </p>
            </div>
          </div>
        ) : null}
      </GlassCard>

      {/* Confusion Matrix + Baseline Comparison */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <GlassCard className="p-5">
          <h2 className="text-base font-bold" style={{ color: "var(--sw-ink)" }}>
            Confusion Matrix (at {(modelInfo.selected_threshold * 100).toFixed(1)}% threshold)
          </h2>
          <p className="mt-0.5 text-xs" style={{ color: "var(--sw-ink-muted)" }}>
            {ex.confusion_matrix}
          </p>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="rounded-2xl border p-4" style={{ background: "var(--sw-low-bg)", borderColor: "var(--sw-low-border)" }}>
              <p className="text-xs font-semibold" style={{ color: "var(--sw-low)" }}>Correctly stayed (TN)</p>
              <p className="mt-1 text-2xl font-bold tabular-nums" style={{ color: "var(--sw-ink)" }}>
                {formatNumber(cm.tn)}
              </p>
              <p className="mt-1 text-[11px]" style={{ color: "var(--sw-ink-secondary)" }}>Predicted stay, actually stayed.</p>
            </div>
            <div className="rounded-2xl border p-4" style={{ background: "var(--sw-med-bg)", borderColor: "var(--sw-med-border)" }}>
              <p className="text-xs font-semibold" style={{ color: "var(--sw-med)" }}>False alarms (FP)</p>
              <p className="mt-1 text-2xl font-bold tabular-nums" style={{ color: "var(--sw-ink)" }}>
                {formatNumber(cm.fp)}
              </p>
              <p className="mt-1 text-[11px]" style={{ color: "var(--sw-ink-secondary)" }}>Flagged as leaving, actually stayed.</p>
            </div>
            <div className="rounded-2xl border p-4" style={{ background: "var(--sw-high-bg)", borderColor: "var(--sw-high-border)" }}>
              <p className="text-xs font-semibold" style={{ color: "var(--sw-high)" }}>Missed leavers (FN)</p>
              <p className="mt-1 text-2xl font-bold tabular-nums" style={{ color: "var(--sw-ink)" }}>
                {formatNumber(cm.fn)}
              </p>
              <p className="mt-1 text-[11px]" style={{ color: "var(--sw-ink-secondary)" }}>Predicted stay, actually left.</p>
            </div>
            <div className="rounded-2xl border p-4" style={{ background: "var(--sw-accent-soft)", borderColor: "var(--sw-glass-border-outer)" }}>
              <p className="text-xs font-semibold" style={{ color: "var(--sw-accent)" }}>Caught leavers (TP)</p>
              <p className="mt-1 text-2xl font-bold tabular-nums" style={{ color: "var(--sw-ink)" }}>
                {formatNumber(cm.tp)}
              </p>
              <p className="mt-1 text-[11px]" style={{ color: "var(--sw-ink-secondary)" }}>Flagged as leaving, actually left.</p>
            </div>
          </div>
        </GlassCard>

        <GlassCard className="p-5">
          <h2 className="text-base font-bold" style={{ color: "var(--sw-ink)" }}>
            Baseline Comparison
          </h2>
          <p className="mt-0.5 text-xs" style={{ color: "var(--sw-ink-muted)" }}>
            Verifying our model beats a simple guesser that always predicts the average churn rate.
          </p>
          <div className="sw-table-region mt-4" role="region" aria-label="Model vs baseline comparison" tabIndex={0}>
            <table className="sw-table">
              <thead>
                <tr>
                  <th scope="col">Metric</th>
                  <th scope="col">Logistic Regression</th>
                  <th scope="col">Dummy Baseline</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">ROC-AUC</th>
                  <td className="tabular-nums font-bold" style={{ color: "var(--sw-accent)" }}>{tm.roc_auc.toFixed(3)}</td>
                  <td className="tabular-nums">{base.roc_auc.toFixed(3)}</td>
                </tr>
                <tr>
                  <th scope="row">PR-AUC</th>
                  <td className="tabular-nums font-bold" style={{ color: "var(--sw-accent)" }}>{tm.pr_auc.toFixed(3)}</td>
                  <td className="tabular-nums">{base.pr_auc.toFixed(3)}</td>
                </tr>
                <tr>
                  <th scope="row">F1 Score</th>
                  <td className="tabular-nums font-bold" style={{ color: "var(--sw-accent)" }}>{tm.f1.toFixed(3)}</td>
                  <td className="tabular-nums">{base.f1.toFixed(3)}</td>
                </tr>
                <tr>
                  <th scope="row">Recall</th>
                  <td className="tabular-nums font-bold" style={{ color: "var(--sw-accent)" }}>{(tm.recall * 100).toFixed(1)}%</td>
                  <td className="tabular-nums">{(base.recall * 100).toFixed(1)}%</td>
                </tr>
                <tr>
                  <th scope="row">Brier Score (lower better)</th>
                  <td className="tabular-nums font-bold" style={{ color: "var(--sw-accent)" }}>{tm.brier_score.toFixed(3)}</td>
                  <td className="tabular-nums">{base.brier_score.toFixed(3)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </GlassCard>
      </div>

      {/* Evaluation Curves: ROC, PR, Calibration */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <GlassCard className="p-5">
          <h2 className="text-base font-bold" style={{ color: "var(--sw-ink)" }}>
            ROC Curve
          </h2>
          <p className="mt-0.5 text-xs" style={{ color: "var(--sw-ink-muted)" }}>
            Higher curve above the dashed line means better ranking of leavers vs stayers.
          </p>
          <div className="mt-4 h-[230px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={rocData} margin={{ top: 8, right: 10, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--sw-chart-grid)" />
                <XAxis dataKey="fpr" type="number" domain={[0, 100]} unit="%" tickLine={false} />
                <YAxis domain={[0, 100]} unit="%" tickLine={false} width={44} />
                <Tooltip formatter={(val) => [`${val}%`, ""]} labelFormatter={(l) => `False alarm rate: ${l}%`} />
                <Line type="monotone" dataKey="tpr" name="Model" stroke="var(--sw-chart-primary)" strokeWidth={2.5} dot={false} isAnimationActive={false} />
                <Line type="linear" dataKey="random" name="Random" stroke="var(--sw-ink-muted)" strokeDasharray="4 4" strokeWidth={1.5} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>

        <GlassCard className="p-5">
          <h2 className="text-base font-bold" style={{ color: "var(--sw-ink)" }}>
            Precision–Recall Curve
          </h2>
          <p className="mt-0.5 text-xs" style={{ color: "var(--sw-ink-muted)" }}>
            Shows how precision holds up as we try to catch more leavers.
          </p>
          <div className="mt-4 h-[230px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={prData} margin={{ top: 8, right: 10, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--sw-chart-grid)" />
                <XAxis dataKey="recall" type="number" domain={[0, 100]} unit="%" tickLine={false} />
                <YAxis domain={[0, 100]} unit="%" tickLine={false} width={44} />
                <Tooltip formatter={(val) => [`${val}%`, "Precision"]} labelFormatter={(l) => `Recall: ${l}%`} />
                <Line type="monotone" dataKey="precision" stroke="var(--sw-chart-secondary)" strokeWidth={2.5} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>

        <GlassCard className="p-5">
          <h2 className="text-base font-bold" style={{ color: "var(--sw-ink)" }}>
            Calibration Curve
          </h2>
          <p className="mt-0.5 text-xs" style={{ color: "var(--sw-ink-muted)" }}>
            {ex.calibration}
          </p>
          <div className="mt-4 h-[230px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={calData} margin={{ top: 8, right: 10, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--sw-chart-grid)" />
                <XAxis dataKey="predicted" type="number" domain={[0, 100]} unit="%" tickLine={false} />
                <YAxis domain={[0, 100]} unit="%" tickLine={false} width={44} />
                <ReferenceLine segment={[{ x: 0, y: 0 }, { x: 100, y: 100 }]} stroke="var(--sw-ink-muted)" strokeDasharray="4 4" />
                <Tooltip formatter={(val) => [`${val}%`, "Actual churn"]} labelFormatter={(l) => `Predicted: ${l}%`} />
                <Line type="monotone" dataKey="actual" stroke="#10b981" strokeWidth={2.5} dot={{ r: 3.5 }} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>
      </div>

      {/* #6 Churn Timing Curves & #10 Fairness Check */}
      <ChurnTimingAndFairnessCards />

      {/* Global Feature Importance + Limitations */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        <GlassCard className="p-5 lg:col-span-3">
          <h2 className="text-base font-bold" style={{ color: "var(--sw-ink)" }}>
            Global Feature Importance (Grouped SHAP)
          </h2>
          <p className="mt-0.5 text-xs" style={{ color: "var(--sw-ink-muted)" }}>
            One-hot columns are merged back into their original feature before averaging absolute log-odds impact.
          </p>
          <div className="mt-4 h-[340px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={globalImp} layout="vertical" margin={{ top: 4, right: 20, left: 10, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--sw-chart-grid)" horizontal={false} />
                <XAxis type="number" tickLine={false} axisLine={false} />
                <YAxis type="category" dataKey="label" tickLine={false} axisLine={false} width={145} />
                <Tooltip
                  formatter={(value, _n, props) => {
                    const strength = (props?.payload as { strength?: string } | undefined)?.strength ?? "";
                    return [`${Number(value).toFixed(3)} mean |log-odds| (${strength})`, "Importance"];
                  }}
                />
                <Bar dataKey="score" fill="var(--sw-chart-primary)" radius={[0, 10, 10, 0]} maxBarSize={24} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>

        <GlassCard className="p-5 lg:col-span-2">
          <h2 className="flex items-center gap-2 text-base font-bold" style={{ color: "var(--sw-ink)" }}>
            <AlertCircle className="h-4 w-4" style={{ color: "var(--sw-med)" }} aria-hidden="true" />
            Known Limitations
          </h2>
          <p className="mt-0.5 text-xs" style={{ color: "var(--sw-ink-muted)" }}>
            Important context before acting on predictions.
          </p>
          <ul className="mt-4 space-y-2.5 text-sm leading-relaxed" style={{ color: "var(--sw-ink-secondary)" }}>
            {modelInfo.limitations.map((lim, i) => (
              <li key={i} className="glass-subcard rounded-2xl px-3.5 py-2.5 text-xs">
                {lim}
              </li>
            ))}
          </ul>
        </GlassCard>
      </div>
    </div>
  );
}
