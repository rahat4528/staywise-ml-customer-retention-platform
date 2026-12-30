"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Compass,
  Gauge,
  SearchCheck,
  ShieldAlert,
  Users,
} from "lucide-react";
import { findSmallestChange } from "@/lib/api";
import type {
  CustomerProfile,
  PredictResponse,
  SmallestChangeResult,
} from "@/lib/types";
import { formatCurrency } from "@/lib/utils";
import { GlassCard } from "./GlassUI";

export function ConfidenceAndOodBadges({
  prediction,
}: {
  prediction: PredictResponse;
}) {
  const conf = prediction.confidence_range;
  const ood = prediction.unfamiliar_warning;

  return (
    <div className="space-y-3">
      {/* #7 Score Confidence Range */}
      {conf ? (
        <div className="glass-subcard p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide" style={{ color: "var(--sw-ink-secondary)" }}>
              <Gauge className="h-4 w-4" style={{ color: "var(--sw-accent)" }} aria-hidden="true" />
              Score Confidence Range ({conf.n_models} resampled models)
            </p>
            <span
              className="rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
              style={{
                background: conf.is_borderline ? "var(--sw-med-bg)" : "var(--sw-low-bg)",
                borderColor: conf.is_borderline ? "var(--sw-med-border)" : "var(--sw-low-border)",
                color: conf.is_borderline ? "var(--sw-med)" : "var(--sw-low)",
              }}
            >
              {conf.is_borderline ? "Borderline" : "Stable band"}
            </span>
          </div>

          <div className="relative mt-3 h-4 w-full overflow-hidden rounded-full" style={{ background: "var(--sw-chart-grid)" }}>
            {/* 30% & 60% boundary ticks */}
            <div className="absolute top-0 bottom-0 left-[30%] w-[1px] bg-slate-500/40" aria-hidden="true" />
            <div className="absolute top-0 bottom-0 left-[60%] w-[1px] bg-slate-500/40" aria-hidden="true" />
            {/* 5th-95th percentile range */}
            <div
              className="absolute top-0.5 bottom-0.5 rounded-full"
              style={{
                left: `${Math.max(0, conf.low_pct)}%`,
                width: `${Math.max(2, conf.high_pct - conf.low_pct)}%`,
                background: conf.is_borderline ? "var(--sw-med)" : "var(--sw-accent)",
                opacity: 0.45,
              }}
              aria-hidden="true"
            />
            {/* Point estimate marker */}
            <div
              className="absolute top-0 bottom-0 w-1.5 -translate-x-1/2 rounded-full"
              style={{ left: `${conf.point_probability_pct}%`, background: "var(--sw-ink)" }}
              aria-hidden="true"
            />
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[11px] tabular-nums" style={{ color: "var(--sw-ink-muted)" }}>
            <span>0%</span>
            <span>
              5th–95th: <strong style={{ color: "var(--sw-ink)" }}>{conf.low_pct.toFixed(1)}% – {conf.high_pct.toFixed(1)}%</strong>
            </span>
            <span>100%</span>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed" style={{ color: "var(--sw-ink-secondary)" }}>
            {conf.explanation}
          </p>
        </div>
      ) : null}

      {/* #8 Unfamiliar Customer Warning */}
      {ood ? (
        <div
          className="rounded-2xl border p-4"
          style={{
            background: ood.is_unfamiliar
              ? ood.severity === "high"
                ? "var(--sw-high-bg)"
                : "var(--sw-med-bg)"
              : "var(--sw-low-bg)",
            borderColor: ood.is_unfamiliar
              ? ood.severity === "high"
                ? "var(--sw-high-border)"
                : "var(--sw-med-border)"
              : "var(--sw-low-border)",
          }}
        >
          <div className="flex items-start gap-2.5">
            {ood.is_unfamiliar ? (
              <ShieldAlert
                className="mt-0.5 h-4 w-4 shrink-0"
                style={{ color: ood.severity === "high" ? "var(--sw-high)" : "var(--sw-med)" }}
                aria-hidden="true"
              />
            ) : (
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0"
                style={{ color: "var(--sw-low)" }}
                aria-hidden="true"
              />
            )}
            <div className="min-w-0 flex-1 text-xs">
              <p
                className="font-bold"
                style={{
                  color: ood.is_unfamiliar
                    ? ood.severity === "high"
                      ? "var(--sw-high)"
                      : "var(--sw-med)"
                    : "var(--sw-low)",
                }}
              >
                {ood.is_unfamiliar ? "Unfamiliar Customer Warning" : "Familiar Profile"}
              </p>
              <p className="mt-0.5 leading-relaxed" style={{ color: "var(--sw-ink-secondary)" }}>
                {ood.summary}{" "}
                <span className="tabular-nums opacity-80">
                  (Distance {ood.neighbor_distance} vs p95 limit {ood.distance_limit_p95}.)
                </span>
              </p>
              {ood.reasons.length > 0 ? (
                <ul className="mt-1.5 list-disc space-y-0.5 pl-4" style={{ color: "var(--sw-ink-secondary)" }}>
                  {ood.reasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function SimilarCustomersCard({
  prediction,
}: {
  prediction: PredictResponse;
}) {
  const sim = prediction.similar_customers;
  if (!sim || !sim.neighbors?.length) return null;

  return (
    <GlassCard className="p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold" style={{ color: "var(--sw-ink)" }}>
            <Users className="h-4 w-4" style={{ color: "var(--sw-accent)" }} aria-hidden="true" />
            Similar Past Customers
          </h2>
          <p className="mt-0.5 text-xs" style={{ color: "var(--sw-ink-muted)" }}>
            {sim.summary} (Excludes the customer themselves.)
          </p>
        </div>
        <span
          className="rounded-full px-3 py-1 text-xs font-bold tabular-nums"
          style={{
            background: sim.churn_share_pct >= 60 ? "var(--sw-high-bg)" : sim.churn_share_pct >= 30 ? "var(--sw-med-bg)" : "var(--sw-low-bg)",
            color: sim.churn_share_pct >= 60 ? "var(--sw-high)" : sim.churn_share_pct >= 30 ? "var(--sw-med)" : "var(--sw-low)",
          }}
        >
          {sim.churned_count}/{sim.k} left ({sim.churn_share_pct.toFixed(0)}%)
        </span>
      </div>

      <div className="sw-table-region mt-3" role="region" aria-label="Similar past customers" tabIndex={0}>
        <table className="sw-table text-xs">
          <thead>
            <tr>
              <th scope="col" className="px-2.5">Customer</th>
              <th scope="col" className="px-2.5">Outcome</th>
              <th scope="col" className="px-2.5">Tenure</th>
              <th scope="col" className="px-2.5">Contract</th>
              <th scope="col" className="px-2.5">Monthly</th>
              <th scope="col" className="px-2.5">Match</th>
            </tr>
          </thead>
          <tbody>
            {sim.neighbors.map((n) => (
              <tr key={n.customerID}>
                <th scope="row" className="px-2.5 font-semibold whitespace-nowrap">{n.customerID}</th>
                <td className="px-2.5">
                  <span
                    className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                    style={{
                      background: n.churned ? "var(--sw-high-bg)" : "var(--sw-low-bg)",
                      color: n.churned ? "var(--sw-high)" : "var(--sw-low)",
                    }}
                  >
                    {n.churned ? "Left" : "Stayed"}
                  </span>
                </td>
                <td className="px-2.5 tabular-nums whitespace-nowrap">{n.tenure} mo</td>
                <td className="px-2.5 whitespace-nowrap">{n.Contract.replace("Month-to-month", "Monthly")}</td>
                <td className="px-2.5 tabular-nums">{formatCurrency(n.MonthlyCharges, 2)}</td>
                <td className="px-2.5 tabular-nums">{(n.similarity_score * 100).toFixed(0)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </GlassCard>
  );
}

export function SmallestChangeCard({
  profile,
  onApplyChanges,
}: {
  profile: CustomerProfile;
  onApplyChanges?: (next: CustomerProfile) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [res, setRes] = useState<SmallestChangeResult | null>(null);
  const [contractDiscount, setContractDiscount] = useState(-3);
  const [techSupportPrice, setTechSupportPrice] = useState(5);
  const [securityPrice, setSecurityPrice] = useState(5);
  const [autopayDiscount, setAutopayDiscount] = useState(-2);

  const handleSearch = async () => {
    setLoading(true);
    setError(null);
    try {
      const priceDeltas: Record<string, Record<string, number>> = {
        Contract: { "Month-to-month": 0, "One year": contractDiscount, "Two year": contractDiscount * 2 },
        TechSupport: { Yes: techSupportPrice, No: -techSupportPrice },
        OnlineSecurity: { Yes: securityPrice, No: -securityPrice },
        PaymentMethod: {
          "Electronic check": 0,
          "Mailed check": 0,
          "Bank transfer (automatic)": autopayDiscount,
          "Credit card (automatic)": autopayDiscount,
        },
        OnlineBackup: { Yes: 5, No: -5 },
        DeviceProtection: { Yes: 5, No: -5 },
        StreamingTV: { Yes: 10, No: -10 },
        StreamingMovies: { Yes: 10, No: -10 },
        MultipleLines: { Yes: 5, No: -5 },
        InternetService: { DSL: -15, "Fiber optic": 15 },
        PaperlessBilling: { Yes: -1, No: 1 },
      };
      const out = await findSmallestChange(profile, priceDeltas, 3);
      setRes(out);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not search for changes.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <GlassCard className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold" style={{ color: "var(--sw-ink)" }}>
            <Compass className="h-4 w-4" style={{ color: "var(--sw-accent)" }} aria-hidden="true" />
            Smallest-Change Finder
          </h2>
          <p className="mt-0.5 text-xs" style={{ color: "var(--sw-ink-muted)" }}>
            Automatically searches 1, 2, then 3 valid changes to contract, payment, or services that lower the risk band. Never changes demographics or history.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleSearch()}
          disabled={loading}
          className="sw-btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs cursor-pointer"
        >
          <SearchCheck className="h-3.5 w-3.5" aria-hidden="true" />
          {loading ? "Searching…" : "Find smallest change"}
        </button>
      </div>

      {/* Editable Price Rules */}
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <label className="text-[11px] font-medium" style={{ color: "var(--sw-ink-muted)" }}>
          1-yr contract $/mo
          <input
            type="number"
            step="1"
            value={contractDiscount}
            onChange={(e) => setContractDiscount(Number(e.target.value))}
            className="sw-input mt-1 py-1.5 text-xs tabular-nums"
          />
        </label>
        <label className="text-[11px] font-medium" style={{ color: "var(--sw-ink-muted)" }}>
          Tech support $/mo
          <input
            type="number"
            step="1"
            value={techSupportPrice}
            onChange={(e) => setTechSupportPrice(Number(e.target.value))}
            className="sw-input mt-1 py-1.5 text-xs tabular-nums"
          />
        </label>
        <label className="text-[11px] font-medium" style={{ color: "var(--sw-ink-muted)" }}>
          Security $/mo
          <input
            type="number"
            step="1"
            value={securityPrice}
            onChange={(e) => setSecurityPrice(Number(e.target.value))}
            className="sw-input mt-1 py-1.5 text-xs tabular-nums"
          />
        </label>
        <label className="text-[11px] font-medium" style={{ color: "var(--sw-ink-muted)" }}>
          Auto-pay $/mo
          <input
            type="number"
            step="1"
            value={autopayDiscount}
            onChange={(e) => setAutopayDiscount(Number(e.target.value))}
            className="sw-input mt-1 py-1.5 text-xs tabular-nums"
          />
        </label>
      </div>

      {error ? (
        <p className="mt-3 flex items-center gap-1.5 text-xs" style={{ color: "var(--sw-high)" }}>
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          {error}
        </p>
      ) : null}

      {res ? (
        <div className="glass-subcard mt-4 p-4 space-y-3">
          <p className="text-sm font-medium" style={{ color: "var(--sw-ink)" }}>
            {res.message}
          </p>
          {res.found && res.changes.length > 0 ? (
            <>
              <div className="space-y-2">
                {res.changes.map((c) => (
                  <div
                    key={c.feature}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
                    style={{ borderColor: "var(--sw-glass-border-outer)" }}
                  >
                    <span className="font-semibold" style={{ color: "var(--sw-ink)" }}>
                      {c.label}: {c.from_value} <ArrowRight className="inline h-3 w-3 mx-1" aria-hidden="true" /> {c.to_value}
                    </span>
                    <span className="tabular-nums" style={{ color: "var(--sw-ink-muted)" }}>
                      {c.price_delta >= 0 ? `+$${c.price_delta.toFixed(2)}` : `-$${Math.abs(c.price_delta).toFixed(2)}`}/mo
                    </span>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                <span style={{ color: "var(--sw-ink-secondary)" }}>
                  Estimated new bill: <strong>{formatCurrency(res.estimated_monthly_bill, 2)}/mo</strong> · Drop:{" "}
                  <strong style={{ color: "var(--sw-low)" }}>-{res.probability_drop_pts.toFixed(1)} pts</strong>
                </span>
                {onApplyChanges ? (
                  <button
                    type="button"
                    onClick={() => {
                      const next = { ...profile, MonthlyCharges: res.estimated_monthly_bill };
                      for (const c of res.changes) {
                        (next as unknown as Record<string, string | number>)[c.feature] = c.to_value;
                      }
                      onApplyChanges(next);
                    }}
                    className="sw-btn-secondary px-3.5 py-1.5 text-xs cursor-pointer"
                  >
                    Load into What-If form
                  </button>
                ) : null}
              </div>
            </>
          ) : null}
        </div>
      ) : null}
    </GlassCard>
  );
}
