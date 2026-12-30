"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Lightbulb, SlidersHorizontal, X } from "lucide-react";
import { predictCustomer } from "@/lib/api";
import type { PredictResponse, ScoredRow } from "@/lib/types";
import { formatCurrency } from "@/lib/utils";
import { ErrorPanel, LoadingPanel, RiskBadge, RiskGauge } from "./GlassUI";
import { FactorChart } from "./FactorChart";
import { ConfidenceAndOodBadges, SimilarCustomersCard } from "./PredictInsights";

export function ExplainDrawer({
  customer,
  onClose,
}: {
  customer: ScoredRow | null;
  onClose: () => void;
}) {
  const [prediction, setPrediction] = useState<PredictResponse | null>(null);
  const [loadedForId, setLoadedForId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorForId, setErrorForId] = useState<string | null>(null);

  useEffect(() => {
    if (!customer) return;
    let active = true;
    const cid = customer.customerID;

    predictCustomer({
      customerID: customer.customerID,
      gender: customer.gender,
      SeniorCitizen: customer.SeniorCitizen,
      Partner: customer.Partner,
      Dependents: customer.Dependents,
      tenure: customer.tenure,
      PhoneService: customer.PhoneService,
      MultipleLines: customer.MultipleLines,
      InternetService: customer.InternetService,
      OnlineSecurity: customer.OnlineSecurity,
      OnlineBackup: customer.OnlineBackup,
      DeviceProtection: customer.DeviceProtection,
      TechSupport: customer.TechSupport,
      StreamingTV: customer.StreamingTV,
      StreamingMovies: customer.StreamingMovies,
      Contract: customer.Contract,
      PaperlessBilling: customer.PaperlessBilling,
      PaymentMethod: customer.PaymentMethod,
      MonthlyCharges: customer.MonthlyCharges,
      TotalCharges: customer.TotalCharges,
    })
      .then((res) => {
        if (active) {
          setPrediction(res);
          setError(null);
          setErrorForId(null);
          setLoadedForId(cid);
        }
      })
      .catch((err) => {
        if (active) {
          setPrediction(null);
          setError(err instanceof Error ? err.message : "Could not load explanation.");
          setErrorForId(cid);
          setLoadedForId(cid);
        }
      });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      active = false;
      window.removeEventListener("keydown", onKey);
    };
  }, [customer, onClose]);

  if (!customer) return null;

  const loading = loadedForId !== customer.customerID;
  const activeError = errorForId === customer.customerID ? error : null;
  const activePrediction = loadedForId === customer.customerID && !activeError ? prediction : null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="explain-drawer-title"
    >
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Close explanation panel"
        onClick={onClose}
        className="fixed inset-0 cursor-pointer bg-slate-950/40 backdrop-blur-[4px]"
      />

      {/* Drawer Panel */}
      <div className="glass-panel-strong relative z-10 flex h-full w-full max-w-xl flex-col overflow-hidden rounded-none border-l sm:rounded-l-[28px]">
        {/* Header */}
        <div
          className="flex items-start justify-between gap-4 border-b px-6 py-5"
          style={{ borderColor: "var(--sw-glass-border-outer)" }}
        >
          <div>
            <p className="text-xs font-semibold tracking-wider uppercase" style={{ color: "var(--sw-ink-muted)" }}>
              Customer explanation
            </p>
            <h2 id="explain-drawer-title" className="mt-1 text-xl font-bold" style={{ color: "var(--sw-ink)" }}>
              {customer.customerID}
            </h2>
            <p className="mt-0.5 text-xs" style={{ color: "var(--sw-ink-secondary)" }}>
              {customer.Contract} · {customer.tenure} mo tenure · {formatCurrency(customer.MonthlyCharges, 2)}/mo
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="glass-pill inline-flex h-9 w-9 shrink-0 items-center justify-center cursor-pointer"
            style={{ color: "var(--sw-ink)" }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {loading ? <LoadingPanel message="Computing SHAP explanation..." /> : null}
          {activeError ? <ErrorPanel message={activeError} /> : null}

          {activePrediction ? (
            <>
              <div className="glass-subcard flex flex-col items-center gap-3 p-5 text-center sm:flex-row sm:text-left">
                <RiskGauge
                  probabilityPct={activePrediction.probability_pct}
                  riskLevel={activePrediction.risk_level}
                />
                <div className="flex-1 space-y-2">
                  <RiskBadge level={activePrediction.risk_level} />
                  <p className="text-sm leading-relaxed" style={{ color: "var(--sw-ink)" }}>
                    {activePrediction.plain_english_summary}
                  </p>
                  <p className="text-xs" style={{ color: "var(--sw-ink-muted)" }}>
                    Monthly revenue at risk:{" "}
                    <strong style={{ color: "var(--sw-ink)" }}>
                      {formatCurrency(activePrediction.monthly_revenue_at_risk, 2)}
                    </strong>
                    {customer.Churn ? (
                      <>
                        {" "}
                        · Actual status: <strong>{customer.Churn === "Yes" ? "Churned" : "Stayed"}</strong>
                      </>
                    ) : null}
                  </p>
                </div>
              </div>

              <ConfidenceAndOodBadges prediction={activePrediction} />

              <div>
                <h3 className="mb-2.5 text-sm font-bold" style={{ color: "var(--sw-ink)" }}>
                  Top factors driving this score
                </h3>
                <FactorChart factors={activePrediction.factors} maxItems={8} />
                <p
                  className="mt-3 rounded-2xl border px-3.5 py-2.5 text-xs leading-relaxed"
                  style={{
                    background: "var(--sw-accent-soft)",
                    borderColor: "var(--sw-glass-border-outer)",
                    color: "var(--sw-ink-secondary)",
                  }}
                >
                  {activePrediction.pattern_disclaimer}
                </p>
              </div>

              <div>
                <h3 className="mb-2.5 flex items-center gap-2 text-sm font-bold" style={{ color: "var(--sw-ink)" }}>
                  <Lightbulb className="h-4 w-4" style={{ color: "var(--sw-med)" }} aria-hidden="true" />
                  Suggested retention ideas
                </h3>
                <div className="space-y-2.5">
                  {activePrediction.suggestions.map((s) => (
                    <div key={`${s.feature}-${s.title}`} className="glass-subcard p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold" style={{ color: "var(--sw-ink)" }}>
                          {s.title}
                        </p>
                        <span
                          className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                          style={{ background: "var(--sw-med-bg)", color: "var(--sw-med)" }}
                        >
                          {s.tag}
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed" style={{ color: "var(--sw-ink-secondary)" }}>
                        {s.action}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <SimilarCustomersCard prediction={activePrediction} />

              <div className="flex flex-wrap gap-2 pt-2">
                <Link
                  href={`/predict?customer=${encodeURIComponent(customer.customerID)}`}
                  onClick={onClose}
                  className="sw-btn-primary inline-flex items-center gap-2 px-5 py-2.5 text-sm no-underline"
                >
                  <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                  Open in What-If Simulator
                </Link>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
