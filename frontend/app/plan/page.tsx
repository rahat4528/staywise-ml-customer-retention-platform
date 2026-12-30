"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  Download,
  FlaskConical,
  Layers,
  Play,
  Sliders,
  Upload,
  Wallet,
} from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  analyzeCampaignCsv,
  createCampaignSplit,
  getCampaignDemo,
  getReasonClusters,
  optimizeBudget,
  runScenario,
} from "@/lib/api";
import { useDataset } from "@/lib/dataset-context";
import type {
  BudgetOptimizeResponse,
  CampaignAnalyzeResponse,
  CampaignSplitResponse,
  ClustersResponse,
  CustomerProfile,
  ScenarioResponse,
} from "@/lib/types";
import { formatCurrency, formatNumber, sanitizeCsvCell } from "@/lib/utils";
import {
  ErrorPanel,
  GlassCard,
  HowToRead,
  LoadingPanel,
  RiskBadge,
} from "@/components/GlassUI";

type TabId = "budget" | "groups" | "scenario" | "campaign";

function downloadObjectsAsCsv(rows: Record<string, unknown>[], filename: string) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const lines = [
    headers.map((h) => sanitizeCsvCell(h)).join(","),
    ...rows.map((r) => headers.map((h) => sanitizeCsvCell(r[h])).join(",")),
  ];
  const blob = new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function ActionPlanPage() {
  const { rows, isUploaded, schema, loading, wakingUp, error, isOffline, reload } = useDataset();
  const [tab, setTab] = useState<TabId>("budget");

  // Shared active rows payload (only send if user uploaded a custom CSV)
  const customRows: CustomerProfile[] | null = isUploaded
    ? rows.map((r) => ({
        customerID: r.customerID,
        gender: r.gender,
        SeniorCitizen: r.SeniorCitizen,
        Partner: r.Partner,
        Dependents: r.Dependents,
        tenure: r.tenure,
        PhoneService: r.PhoneService,
        MultipleLines: r.MultipleLines,
        InternetService: r.InternetService,
        OnlineSecurity: r.OnlineSecurity,
        OnlineBackup: r.OnlineBackup,
        DeviceProtection: r.DeviceProtection,
        TechSupport: r.TechSupport,
        StreamingTV: r.StreamingTV,
        StreamingMovies: r.StreamingMovies,
        Contract: r.Contract,
        PaperlessBilling: r.PaperlessBilling,
        PaymentMethod: r.PaymentMethod,
        MonthlyCharges: r.MonthlyCharges,
        TotalCharges: r.TotalCharges,
      }))
    : null;

  // #1 Budget Optimizer state
  const [budget, setBudget] = useState(5000);
  const [offerCost, setOfferCost] = useState(25);
  const [successRatePct, setSuccessRatePct] = useState(25);
  const [monthsKept, setMonthsKept] = useState(6);
  const [budgetMinRisk, setBudgetMinRisk] = useState("Medium");
  const [budgetRes, setBudgetRes] = useState<BudgetOptimizeResponse | null>(null);
  const [budgetLoading, setBudgetLoading] = useState(false);

  // #4 Reason-Based Risk Groups state
  const [clusterMinRisk, setClusterMinRisk] = useState("High");
  const [clusterRes, setClusterRes] = useState<ClustersResponse | null>(null);
  const [clusterLoading, setClusterLoading] = useState(false);

  // #11 Portfolio Scenario Lab state
  const [filterContract, setFilterContract] = useState("Month-to-month");
  const [filterRisk, setFilterRisk] = useState("All");
  const [changeFeature, setChangeFeature] = useState("Contract");
  const [changeValue, setChangeValue] = useState("One year");
  const [adoptionPct, setAdoptionPct] = useState(30);
  const [scenarioRes, setScenarioRes] = useState<ScenarioResponse | null>(null);
  const [scenarioLoading, setScenarioLoading] = useState(false);

  // #3 Campaign Test Lab state
  const [splitSize, setSplitSize] = useState(400);
  const [splitRisk, setSplitRisk] = useState("High");
  const [splitRes, setSplitRes] = useState<CampaignSplitResponse | null>(null);
  const [analyzeRes, setAnalyzeRes] = useState<CampaignAnalyzeResponse | null>(null);
  const [campError, setCampError] = useState<string | null>(null);
  const [campLoading, setCampLoading] = useState(false);

  const runBudget = async () => {
    setBudgetLoading(true);
    try {
      const res = await optimizeBudget({
        budget,
        offer_cost: offerCost,
        success_rate: successRatePct / 100,
        months_kept: monthsKept,
        min_risk_level: budgetMinRisk,
        rows: customRows,
      });
      setBudgetRes(res);
    } finally {
      setBudgetLoading(false);
    }
  };

  const runClusters = async () => {
    setClusterLoading(true);
    try {
      const res = await getReasonClusters({
        min_risk_level: clusterMinRisk,
        rows: customRows,
      });
      setClusterRes(res);
    } finally {
      setClusterLoading(false);
    }
  };

  const handleRunScenario = async () => {
    setScenarioLoading(true);
    try {
      const res = await runScenario({
        filter_contract: filterContract,
        filter_risk: filterRisk,
        change_feature: changeFeature,
        change_value: changeValue,
        adoption_rate: adoptionPct / 100,
        rows: customRows,
      });
      setScenarioRes(res);
    } finally {
      setScenarioLoading(false);
    }
  };

  // Auto-run Budget Optimizer once on first visit
  useEffect(() => {
    if (!schema || budgetRes || budgetLoading) return;
    let active = true;
    optimizeBudget({
      budget: 5000,
      offer_cost: 25,
      success_rate: 0.25,
      months_kept: 6,
      min_risk_level: "Medium",
      rows: isUploaded ? customRows : null,
    })
      .then((res) => {
        if (active) setBudgetRes(res);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schema]);

  if (loading) return <LoadingPanel wakingUp={wakingUp} />;
  if (error || !schema) {
    return (
      <ErrorPanel
        message={error ?? "Could not load action planning tools."}
        isOffline={isOffline}
        onRetry={() => void reload()}
      />
    );
  }

  const actionableFeatures = [
    "Contract",
    "PaymentMethod",
    "TechSupport",
    "OnlineSecurity",
    "PaperlessBilling",
    "InternetService",
  ];
  const changeOptions = schema.allowed_categories[changeFeature] ?? [];

  return (
    <div className="sw-fade-in space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight" style={{ color: "var(--sw-ink)" }}>
          Retention Action Plan
        </h1>
        <p className="mt-1.5 max-w-3xl text-sm leading-relaxed" style={{ color: "var(--sw-ink-secondary)" }}>
          Turn churn risk scores into a concrete spending plan, reason-based customer groups, portfolio simulations, and controlled offer experiments.
        </p>
      </div>

      <HowToRead
        points={[
          "Budget Optimizer ranks customers by expected net gain (risk × success rate × bill × months kept − offer cost) and never exceeds your budget.",
          "Reason-Based Groups cluster at-risk customers by why they might leave (K-Means on SHAP values).",
          "Portfolio Scenario Lab simulates changes across a group using editable assumptions — not guaranteed outcomes.",
          "Campaign Test Lab creates balanced offer vs. control groups so you can measure whether an offer actually works.",
        ]}
      />

      {/* Tabs */}
      <div className="glass-pill inline-flex flex-wrap gap-1 p-1.5" role="tablist" aria-label="Action plan tools">
        {([
          { id: "budget", label: "Budget Optimizer", icon: Wallet },
          { id: "groups", label: "Risk Groups", icon: Layers },
          { id: "scenario", label: "Scenario Lab", icon: Sliders },
          { id: "campaign", label: "Campaign Lab", icon: FlaskConical },
        ] as const).map(({ id, label, icon: Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(id)}
              className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold cursor-pointer transition-colors sm:text-sm"
              style={{
                background: active ? "var(--sw-accent)" : "transparent",
                color: active ? "var(--sw-accent-ink)" : "var(--sw-ink-secondary)",
              }}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* --- #1 BUDGET OPTIMIZER --- */}
      {tab === "budget" ? (
        <div className="space-y-5">
          <GlassCard className="p-5">
            <h2 className="text-base font-bold" style={{ color: "var(--sw-ink)" }}>
              Retention Budget Assumptions
            </h2>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <label className="text-xs font-semibold" style={{ color: "var(--sw-ink-secondary)" }}>
                Total budget ($)
                <input type="number" min={0} step={100} value={budget} onChange={(e) => setBudget(Number(e.target.value))} className="sw-input mt-1 tabular-nums" />
              </label>
              <label className="text-xs font-semibold" style={{ color: "var(--sw-ink-secondary)" }}>
                Offer cost / customer ($)
                <input type="number" min={1} step={1} value={offerCost} onChange={(e) => setOfferCost(Number(e.target.value))} className="sw-input mt-1 tabular-nums" />
              </label>
              <label className="text-xs font-semibold" style={{ color: "var(--sw-ink-secondary)" }}>
                Assumed success rate (%)
                <input type="number" min={1} max={100} step={1} value={successRatePct} onChange={(e) => setSuccessRatePct(Number(e.target.value))} className="sw-input mt-1 tabular-nums" />
              </label>
              <label className="text-xs font-semibold" style={{ color: "var(--sw-ink-secondary)" }}>
                Months kept if saved
                <input type="number" min={1} max={60} step={1} value={monthsKept} onChange={(e) => setMonthsKept(Number(e.target.value))} className="sw-input mt-1 tabular-nums" />
              </label>
              <label className="text-xs font-semibold" style={{ color: "var(--sw-ink-secondary)" }}>
                Minimum risk band
                <select value={budgetMinRisk} onChange={(e) => setBudgetMinRisk(e.target.value)} className="sw-input mt-1">
                  <option value="High">High only (60%+)</option>
                  <option value="Medium">Medium &amp; High (30%+)</option>
                  <option value="All">All customers</option>
                </select>
              </label>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button type="button" onClick={() => void runBudget()} disabled={budgetLoading} className="sw-btn-primary inline-flex items-center gap-2 px-5 py-2.5 text-sm cursor-pointer">
                <Play className="h-4 w-4" aria-hidden="true" />
                {budgetLoading ? "Optimizing…" : "Optimize budget"}
              </button>
              {budgetRes && budgetRes.selected_customers.length > 0 ? (
                <button
                  type="button"
                  onClick={() => downloadObjectsAsCsv(budgetRes.selected_customers as unknown as Record<string, unknown>[], "staywise-budget-plan.csv")}
                  className="sw-btn-secondary inline-flex items-center gap-2 px-4 py-2.5 text-sm cursor-pointer"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Export contact list ({budgetRes.selected_count})
                </button>
              ) : null}
            </div>
          </GlassCard>

          {budgetRes ? (
            <>
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <GlassCard className="p-4">
                  <p className="text-xs font-semibold uppercase" style={{ color: "var(--sw-ink-muted)" }}>Customers selected</p>
                  <p className="mt-1 text-2xl font-bold tabular-nums" style={{ color: "var(--sw-ink)" }}>{formatNumber(budgetRes.selected_count)}</p>
                  <p className="text-[11px]" style={{ color: "var(--sw-ink-muted)" }}>of {formatNumber(budgetRes.eligible_positive_count)} positive-gain</p>
                </GlassCard>
                <GlassCard className="p-4">
                  <p className="text-xs font-semibold uppercase" style={{ color: "var(--sw-ink-muted)" }}>Total spend</p>
                  <p className="mt-1 text-2xl font-bold tabular-nums" style={{ color: "var(--sw-ink)" }}>{formatCurrency(budgetRes.total_spend)}</p>
                  <p className="text-[11px]" style={{ color: "var(--sw-low)" }}>{formatCurrency(budgetRes.remaining_budget)} unspent (under budget)</p>
                </GlassCard>
                <GlassCard className="p-4">
                  <p className="text-xs font-semibold uppercase" style={{ color: "var(--sw-ink-muted)" }}>Expected net gain</p>
                  <p className="mt-1 text-2xl font-bold tabular-nums" style={{ color: "var(--sw-low)" }}>{formatCurrency(budgetRes.expected_net_gain)}</p>
                  <p className="text-[11px]" style={{ color: "var(--sw-ink-muted)" }}>Saved: {formatCurrency(budgetRes.expected_revenue_saved)}</p>
                </GlassCard>
                <GlassCard className="p-4">
                  <p className="text-xs font-semibold uppercase" style={{ color: "var(--sw-ink-muted)" }}>Estimated ROI</p>
                  <p className="mt-1 text-2xl font-bold tabular-nums" style={{ color: "var(--sw-accent)" }}>{budgetRes.roi_ratio.toFixed(2)}×</p>
                  <p className="text-[11px]" style={{ color: "var(--sw-ink-muted)" }}>net gain per $1 spent</p>
                </GlassCard>
              </div>

              <div className="rounded-2xl border px-4 py-3 text-xs" style={{ background: "var(--sw-med-bg)", borderColor: "var(--sw-med-border)", color: "var(--sw-ink-secondary)" }}>
                <strong>Assumption notice:</strong> {budgetRes.disclaimer}
              </div>

              {budgetRes.curve.length > 0 ? (
                <GlassCard className="p-5">
                  <h3 className="text-sm font-bold" style={{ color: "var(--sw-ink)" }}>Cumulative Expected Net Gain vs. Spend</h3>
                  <div className="mt-3 h-[240px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={budgetRes.curve} margin={{ top: 8, right: 16, left: 4, bottom: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--sw-chart-grid)" />
                        <XAxis dataKey="spend" tickFormatter={(v) => `$${v}`} tickLine={false} />
                        <YAxis tickFormatter={(v) => `$${v}`} tickLine={false} width={62} />
                        <Tooltip formatter={(v) => [formatCurrency(Number(v)), "Expected net gain"]} labelFormatter={(l) => `Spend: ${formatCurrency(Number(l))}`} />
                        <Line type="monotone" dataKey="cumulative_net_gain" stroke="#10b981" strokeWidth={2.5} dot={false} isAnimationActive={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </GlassCard>
              ) : null}

              <GlassCard className="p-5">
                <h3 className="mb-3 text-sm font-bold" style={{ color: "var(--sw-ink)" }}>Top Selected Customers (first 15)</h3>
                <div className="sw-table-region" role="region" aria-label="Selected budget customers" tabIndex={0}>
                  <table className="sw-table">
                    <thead>
                      <tr>
                        <th scope="col">ID</th>
                        <th scope="col">Risk</th>
                        <th scope="col">Prob.</th>
                        <th scope="col">Contract</th>
                        <th scope="col">Monthly</th>
                        <th scope="col">Expected Saved</th>
                        <th scope="col">Net Gain</th>
                      </tr>
                    </thead>
                    <tbody>
                      {budgetRes.selected_customers.slice(0, 15).map((c) => (
                        <tr key={c.customerID}>
                          <th scope="row" className="font-semibold whitespace-nowrap">{c.customerID}</th>
                          <td><RiskBadge level={c.risk_level} showLabel={false} /></td>
                          <td className="tabular-nums">{c.probability_pct.toFixed(1)}%</td>
                          <td className="whitespace-nowrap">{c.Contract}</td>
                          <td className="tabular-nums">{formatCurrency(c.MonthlyCharges, 2)}</td>
                          <td className="tabular-nums">{formatCurrency(c.expected_saved, 2)}</td>
                          <td className="tabular-nums font-bold" style={{ color: "var(--sw-low)" }}>{formatCurrency(c.expected_net_gain, 2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </GlassCard>
            </>
          ) : null}
        </div>
      ) : null}

      {/* --- #4 REASON-BASED RISK GROUPS --- */}
      {tab === "groups" ? (
        <div className="space-y-5">
          <GlassCard className="flex flex-wrap items-end justify-between gap-4 p-5">
            <div>
              <h2 className="text-base font-bold" style={{ color: "var(--sw-ink)" }}>Reason-Based Risk Groups</h2>
              <p className="mt-0.5 text-xs" style={{ color: "var(--sw-ink-muted)" }}>
                Clusters at-risk customers using K-Means on their grouped SHAP explanations, automatically picking k = 2–6 by silhouette score.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <select value={clusterMinRisk} onChange={(e) => setClusterMinRisk(e.target.value)} className="sw-input w-auto text-sm">
                <option value="High">High risk only (60%+)</option>
                <option value="Medium">Medium &amp; High (30%+)</option>
              </select>
              <button type="button" onClick={() => void runClusters()} disabled={clusterLoading} className="sw-btn-primary inline-flex items-center gap-2 px-5 py-2.5 text-sm cursor-pointer">
                <Layers className="h-4 w-4" aria-hidden="true" />
                {clusterLoading ? "Clustering…" : "Build risk groups"}
              </button>
            </div>
          </GlassCard>

          {clusterRes ? (
            <>
              <p className="text-xs" style={{ color: "var(--sw-ink-secondary)" }}>{clusterRes.note}</p>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {clusterRes.groups.map((g) => (
                  <GlassCard key={g.cluster_id} className="p-5 flex flex-col justify-between">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-base font-bold" style={{ color: "var(--sw-ink)" }}>{g.name}</h3>
                        <span className="rounded-full px-2.5 py-1 text-xs font-bold tabular-nums" style={{ background: "var(--sw-accent-soft)", color: "var(--sw-accent)" }}>
                          {formatNumber(g.size)} ({g.share_pct}%)
                        </span>
                      </div>
                      <p className="mt-1 text-xs" style={{ color: "var(--sw-ink-muted)" }}>
                        Avg risk: <strong style={{ color: "var(--sw-high)" }}>{g.avg_risk_pct}%</strong> · Revenue at risk: <strong>{formatCurrency(g.monthly_revenue_at_risk)}/mo</strong>
                      </p>
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {g.top_reasons.map((r) => (
                          <span key={r.feature} className="glass-subcard rounded-full px-2.5 py-1 text-[11px] font-medium">
                            {r.label} (+{r.mean_shap.toFixed(2)})
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="mt-4 rounded-2xl border px-3.5 py-2.5 text-xs" style={{ background: "var(--sw-low-bg)", borderColor: "var(--sw-low-border)", color: "var(--sw-ink)" }}>
                      <strong>Plan to test:</strong> {g.suggested_action}
                    </div>
                  </GlassCard>
                ))}
              </div>
            </>
          ) : null}
        </div>
      ) : null}

      {/* --- #11 PORTFOLIO SCENARIO LAB --- */}
      {tab === "scenario" ? (
        <div className="space-y-5">
          <GlassCard className="p-5">
            <h2 className="text-base font-bold" style={{ color: "var(--sw-ink)" }}>Portfolio Scenario Lab (Simulation)</h2>
            <p className="mt-0.5 text-xs" style={{ color: "var(--sw-ink-muted)" }}>
              Filter a customer group, apply an actionable change from the Smallest-Change Finder rules, and estimate the portfolio-wide effect.
            </p>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <label className="text-xs font-semibold" style={{ color: "var(--sw-ink-secondary)" }}>
                Contract filter
                <select value={filterContract} onChange={(e) => setFilterContract(e.target.value)} className="sw-input mt-1">
                  <option value="All">All contracts</option>
                  <option value="Month-to-month">Month-to-month</option>
                  <option value="One year">One year</option>
                  <option value="Two year">Two year</option>
                </select>
              </label>
              <label className="text-xs font-semibold" style={{ color: "var(--sw-ink-secondary)" }}>
                Risk filter
                <select value={filterRisk} onChange={(e) => setFilterRisk(e.target.value)} className="sw-input mt-1">
                  <option value="All">All bands</option>
                  <option value="High">High only</option>
                  <option value="Medium">Medium only</option>
                </select>
              </label>
              <label className="text-xs font-semibold" style={{ color: "var(--sw-ink-secondary)" }}>
                Change feature
                <select
                  value={changeFeature}
                  onChange={(e) => {
                    const f = e.target.value;
                    setChangeFeature(f);
                    const opts = schema.allowed_categories[f] ?? [];
                    setChangeValue(opts[0] ?? "");
                  }}
                  className="sw-input mt-1"
                >
                  {actionableFeatures.map((f) => (
                    <option key={f} value={f}>{schema.feature_labels[f] || f}</option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold" style={{ color: "var(--sw-ink-secondary)" }}>
                New value
                <select value={changeValue} onChange={(e) => setChangeValue(e.target.value)} className="sw-input mt-1">
                  {changeOptions.map((v) => <option key={v} value={v}>{v}</option>)}
                </select>
              </label>
              <label className="text-xs font-semibold" style={{ color: "var(--sw-ink-secondary)" }}>
                Adoption rate ({adoptionPct}%)
                <input type="range" min={5} max={100} step={5} value={adoptionPct} onChange={(e) => setAdoptionPct(Number(e.target.value))} className="sw-slider mt-3 w-full" />
              </label>
            </div>
            <button type="button" onClick={() => void handleRunScenario()} disabled={scenarioLoading} className="sw-btn-primary mt-4 inline-flex items-center gap-2 px-5 py-2.5 text-sm cursor-pointer">
              <Play className="h-4 w-4" aria-hidden="true" />
              {scenarioLoading ? "Simulating…" : "Run portfolio simulation"}
            </button>
          </GlassCard>

          {scenarioRes ? (
            <GlassCard strong className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="rounded-full border px-3 py-1 text-xs font-bold" style={{ background: "var(--sw-med-bg)", borderColor: "var(--sw-med-border)", color: "var(--sw-med)" }}>
                  Simulation — {formatNumber(scenarioRes.expected_adopters)} of {formatNumber(scenarioRes.matched_customers)} matched customers adopt
                </span>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="glass-subcard p-4">
                  <p className="text-xs" style={{ color: "var(--sw-ink-muted)" }}>Avg Churn Risk</p>
                  <p className="mt-1 text-xl font-bold tabular-nums">{scenarioRes.before.avg_risk_pct}% → {scenarioRes.after.avg_risk_pct}%</p>
                  <p className="text-xs font-semibold" style={{ color: scenarioRes.delta.avg_risk_pts <= 0 ? "var(--sw-low)" : "var(--sw-high)" }}>
                    {scenarioRes.delta.avg_risk_pts > 0 ? "+" : ""}{scenarioRes.delta.avg_risk_pts} pts
                  </p>
                </div>
                <div className="glass-subcard p-4">
                  <p className="text-xs" style={{ color: "var(--sw-ink-muted)" }}>High-Risk Count</p>
                  <p className="mt-1 text-xl font-bold tabular-nums">{formatNumber(scenarioRes.before.high_risk_count)} → {formatNumber(scenarioRes.after.high_risk_count)}</p>
                  <p className="text-xs font-semibold" style={{ color: scenarioRes.delta.high_risk_count <= 0 ? "var(--sw-low)" : "var(--sw-high)" }}>
                    {scenarioRes.delta.high_risk_count > 0 ? "+" : ""}{scenarioRes.delta.high_risk_count} accounts
                  </p>
                </div>
                <div className="glass-subcard p-4">
                  <p className="text-xs" style={{ color: "var(--sw-ink-muted)" }}>Monthly Revenue at Risk</p>
                  <p className="mt-1 text-xl font-bold tabular-nums">{formatCurrency(scenarioRes.before.monthly_revenue_at_risk)} → {formatCurrency(scenarioRes.after.monthly_revenue_at_risk)}</p>
                  <p className="text-xs font-semibold" style={{ color: scenarioRes.delta.monthly_revenue_at_risk <= 0 ? "var(--sw-low)" : "var(--sw-high)" }}>
                    {scenarioRes.delta.monthly_revenue_at_risk > 0 ? "+" : ""}{formatCurrency(scenarioRes.delta.monthly_revenue_at_risk)}/mo
                  </p>
                </div>
              </div>
              <p className="text-xs" style={{ color: "var(--sw-ink-muted)" }}>{scenarioRes.disclaimer}</p>
            </GlassCard>
          ) : null}
        </div>
      ) : null}

      {/* --- #3 CAMPAIGN TEST LAB --- */}
      {tab === "campaign" ? (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <GlassCard className="p-5">
              <h2 className="text-base font-bold" style={{ color: "var(--sw-ink)" }}>1. Create Balanced Offer / Control Split</h2>
              <p className="mt-0.5 text-xs" style={{ color: "var(--sw-ink-muted)" }}>
                Randomly pairs customers of similar risk so both groups start on a level playing field.
              </p>
              <div className="mt-4 grid grid-cols-2 gap-3">
                <label className="text-xs font-semibold" style={{ color: "var(--sw-ink-secondary)" }}>
                  Total customers
                  <input type="number" min={10} max={5000} step={10} value={splitSize} onChange={(e) => setSplitSize(Number(e.target.value))} className="sw-input mt-1 tabular-nums" />
                </label>
                <label className="text-xs font-semibold" style={{ color: "var(--sw-ink-secondary)" }}>
                  Target risk band
                  <select value={splitRisk} onChange={(e) => setSplitRisk(e.target.value)} className="sw-input mt-1">
                    <option value="High">High only (60%+)</option>
                    <option value="Medium+">Medium &amp; High (30%+)</option>
                    <option value="All">All customers</option>
                  </select>
                </label>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={campLoading}
                  onClick={async () => {
                    setCampLoading(true);
                    setCampError(null);
                    try {
                      const r = await createCampaignSplit({ sample_size: splitSize, seed: 42, risk_filter: splitRisk, rows: customRows });
                      setSplitRes(r);
                    } catch (e) {
                      setCampError(e instanceof Error ? e.message : "Could not create split.");
                    } finally {
                      setCampLoading(false);
                    }
                  }}
                  className="sw-btn-primary px-4 py-2 text-sm cursor-pointer"
                >
                  Generate split
                </button>
                {splitRes ? (
                  <button
                    type="button"
                    onClick={() => downloadObjectsAsCsv(splitRes.rows as unknown as Record<string, unknown>[], "staywise-campaign-split.csv")}
                    className="sw-btn-secondary inline-flex items-center gap-1.5 px-4 py-2 text-sm cursor-pointer"
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    Export CSV ({splitRes.total_assigned})
                  </button>
                ) : null}
              </div>
              {splitRes ? (
                <div className="glass-subcard mt-4 p-3.5 text-xs space-y-1">
                  <p><strong>Offer:</strong> {splitRes.offer_count} customers (avg risk {splitRes.offer_avg_risk_pct}%) · <strong>Control:</strong> {splitRes.control_count} customers (avg risk {splitRes.control_avg_risk_pct}%)</p>
                  <p style={{ color: "var(--sw-ink-muted)" }}>Risk balance gap: {splitRes.risk_balance_diff_pts} pts. {splitRes.note}</p>
                </div>
              ) : null}
            </GlassCard>

            <GlassCard className="p-5">
              <h2 className="text-base font-bold" style={{ color: "var(--sw-ink)" }}>2. Analyze Campaign Outcomes</h2>
              <p className="mt-0.5 text-xs" style={{ color: "var(--sw-ink-muted)" }}>
                Upload the same CSV after filling in <code>outcome_churned</code> (Yes/No), or preview a clearly labeled synthetic demo.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <label className="sw-btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm cursor-pointer">
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  Upload outcomes CSV
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    className="sr-only"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      setCampError(null);
                      try {
                        const r = await analyzeCampaignCsv(f);
                        setAnalyzeRes(r);
                      } catch (err) {
                        setCampError(err instanceof Error ? err.message : "Could not analyze CSV.");
                      }
                      e.target.value = "";
                    }}
                  />
                </label>
                <button
                  type="button"
                  onClick={async () => {
                    setCampError(null);
                    const r = await getCampaignDemo();
                    setAnalyzeRes(r);
                  }}
                  className="sw-btn-secondary px-4 py-2 text-sm cursor-pointer"
                >
                  Load synthetic demo
                </button>
              </div>

              {campError ? (
                <p className="mt-3 flex items-center gap-1.5 text-xs" style={{ color: "var(--sw-high)" }}>
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                  {campError}
                </p>
              ) : null}

              {analyzeRes ? (
                <div className="glass-subcard mt-4 p-4 space-y-2.5 text-xs">
                  {analyzeRes.is_synthetic_demo ? (
                    <span className="inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold" style={{ background: "var(--sw-med-bg)", color: "var(--sw-med)" }}>
                      Synthetic demo data — not real offer results
                    </span>
                  ) : null}
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div>
                      <p style={{ color: "var(--sw-ink-muted)" }}>Offer churn</p>
                      <p className="text-lg font-bold tabular-nums">{analyzeRes.offer.churn_rate_pct}%</p>
                      <p className="opacity-70">({analyzeRes.offer.churned}/{analyzeRes.offer.n})</p>
                    </div>
                    <div>
                      <p style={{ color: "var(--sw-ink-muted)" }}>Control churn</p>
                      <p className="text-lg font-bold tabular-nums">{analyzeRes.control.churn_rate_pct}%</p>
                      <p className="opacity-70">({analyzeRes.control.churned}/{analyzeRes.control.n})</p>
                    </div>
                    <div>
                      <p style={{ color: "var(--sw-ink-muted)" }}>Difference</p>
                      <p className="text-lg font-bold tabular-nums" style={{ color: analyzeRes.difference_pts < 0 ? "var(--sw-low)" : "var(--sw-high)" }}>
                        {analyzeRes.difference_pts > 0 ? "+" : ""}{analyzeRes.difference_pts} pts
                      </p>
                      <p className="opacity-70">p = {analyzeRes.p_value.toFixed(4)}</p>
                    </div>
                  </div>
                  <p>95% CI: <strong>[{analyzeRes.ci_95_low_pts} pts, {analyzeRes.ci_95_high_pts} pts]</strong></p>
                  <p className="font-medium" style={{ color: "var(--sw-ink)" }}>{analyzeRes.verdict}</p>
                  {analyzeRes.warning_text ? (
                    <p className="rounded-xl p-2" style={{ background: "var(--sw-med-bg)", color: "var(--sw-med)" }}>
                      {analyzeRes.warning_text}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </GlassCard>
          </div>
        </div>
      ) : null}
    </div>
  );
}
