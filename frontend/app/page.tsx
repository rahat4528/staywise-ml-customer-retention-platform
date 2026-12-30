"use client";

import React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CalendarOff,
  DollarSign,
  TrendingDown,
  Upload,
  Users,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useDataset } from "@/lib/dataset-context";
import { formatCurrency, formatNumber, formatPercent } from "@/lib/utils";
import {
  ErrorPanel,
  GlassCard,
  HowToRead,
  LoadingPanel,
  MetricCard,
} from "@/components/GlassUI";

const RISK_COLORS: Record<string, string> = {
  Low: "#10b981",
  Medium: "#f59e0b",
  High: "#f43f5e",
};

function buildCustomerFilterHref(hint: Record<string, string>): string {
  const params = new URLSearchParams();
  Object.entries(hint).forEach(([k, v]) => params.set(k, v));
  const qs = params.toString();
  return qs ? `/customers?${qs}` : "/customers";
}

export default function OverviewPage() {
  const {
    summary,
    modelInfo,
    loading,
    wakingUp,
    error,
    isOffline,
    reload,
    isUploaded,
    uploadedFilename,
  } = useDataset();

  if (loading) {
    return <LoadingPanel wakingUp={wakingUp} />;
  }

  if (error || !summary) {
    return (
      <ErrorPanel
        message={error ?? "Overview metrics are unavailable."}
        isOffline={isOffline}
        onRetry={() => void reload()}
      />
    );
  }

  const hasActual = summary.has_actual_churn;
  const chartMetricLabel = hasActual ? "Actual churn rate" : "Avg predicted risk";

  const tenureData = summary.by_tenure.map((d) => ({
    label: d.label,
    pct: Number(
      ((hasActual && d.actual_churn_rate !== null ? d.actual_churn_rate : d.avg_probability) * 100).toFixed(1)
    ),
    total: d.total,
    highRisk: d.high_risk_count,
  }));

  const contractData = summary.by_contract.map((d) => ({
    label: d.label,
    pct: Number(
      ((hasActual && d.actual_churn_rate !== null ? d.actual_churn_rate : d.avg_probability) * 100).toFixed(1)
    ),
    total: d.total,
    highRisk: d.high_risk_count,
  }));

  const paymentData = summary.by_payment_method.map((d) => ({
    label: d.label.replace(" (automatic)", " (auto)"),
    fullLabel: d.label,
    pct: Number(
      ((hasActual && d.actual_churn_rate !== null ? d.actual_churn_rate : d.avg_probability) * 100).toFixed(1)
    ),
    total: d.total,
  }));

  const topDrivers = (modelInfo?.global_importance ?? []).slice(0, 8).map((item) => ({
    label: item.label.replace(" add-on", ""),
    score: item.mean_abs_shap,
    strength: item.strength,
  }));

  const pieData = summary.risk_breakdown.map((b) => ({
    name: b.label,
    level: b.risk_level,
    value: b.count,
    sharePct: (b.share * 100).toFixed(1),
    rev: b.revenue_at_risk,
  }));

  return (
    <div className="sw-fade-in space-y-6">
      {/* Hero Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="rounded-full border px-3 py-1 text-xs font-semibold"
              style={{
                background: "var(--sw-accent-soft)",
                borderColor: "var(--sw-glass-border-outer)",
                color: "var(--sw-accent)",
              }}
            >
              {isUploaded
                ? `Uploaded: ${uploadedFilename ?? "CSV"}`
                : summary.is_synthetic
                ? "Synthetic sample dataset"
                : `Dataset: ${summary.source_name}`}
            </span>
            {!hasActual ? (
              <span
                className="rounded-full border px-3 py-1 text-xs font-semibold"
                style={{
                  background: "var(--sw-med-bg)",
                  borderColor: "var(--sw-med-border)",
                  color: "var(--sw-med)",
                }}
              >
                No Churn column — showing predicted risk
              </span>
            ) : null}
          </div>
          <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl" style={{ color: "var(--sw-ink)" }}>
            Customer Retention Overview
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed sm:text-base" style={{ color: "var(--sw-ink-secondary)" }}>
            See at a glance how many customers may leave, how much monthly revenue is exposed, and which segments need attention first.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/data"
            className="sw-btn-secondary inline-flex items-center gap-2 px-4 py-2.5 text-sm no-underline"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            Upload CSV
          </Link>
          <Link
            href="/customers?risk=High"
            className="sw-btn-primary inline-flex items-center gap-2 px-4 py-2.5 text-sm no-underline"
          >
            View high-risk customers
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </div>

      {/* How to read */}
      <HowToRead
        points={[
          "Risk bands group every customer by predicted chance of leaving: Low (below 30%), Medium (30% to under 60%), and High (60% or higher).",
          "Monthly revenue at risk adds up each customer's monthly bill multiplied by their predicted chance of leaving.",
          "Click any insight card below to open the exact matching customers on the Customers page.",
          "All patterns come from historical data — they highlight where to focus outreach, not proven causes.",
        ]}
      />

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label="Total customers"
          value={formatNumber(summary.total_customers)}
          subtitle={`Total monthly billing: ${formatCurrency(summary.total_monthly_revenue)}`}
          icon={<Users className="h-5 w-5" />}
        />
        {hasActual && summary.actual_churn_rate !== null ? (
          <MetricCard
            label="Actual churn rate"
            value={formatPercent(summary.actual_churn_rate)}
            subtitle={`${formatNumber(summary.actual_churn_count ?? 0)} customers recorded as left`}
            icon={<TrendingDown className="h-5 w-5" />}
            tone="accent"
          />
        ) : (
          <MetricCard
            label="Avg predicted risk"
            value={formatPercent(summary.avg_predicted_probability)}
            subtitle={`${formatNumber(summary.predicted_churn_count)} flagged at threshold ${(summary.classification_threshold * 100).toFixed(1)}%`}
            icon={<TrendingDown className="h-5 w-5" />}
            tone="accent"
          />
        )}
        <MetricCard
          label="High-risk customers"
          value={formatNumber(summary.high_risk_count)}
          subtitle={`${((summary.high_risk_count / Math.max(1, summary.total_customers)) * 100).toFixed(1)}% with 60%+ churn risk`}
          icon={<AlertTriangle className="h-5 w-5" />}
          tone="high"
        />
        <MetricCard
          label="Monthly revenue at risk"
          value={formatCurrency(summary.monthly_revenue_at_risk)}
          subtitle="Sum of probability × monthly charge"
          icon={<DollarSign className="h-5 w-5" />}
          tone="high"
        />
      </div>

      {/* Plain-language calculated Insights */}
      <div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold" style={{ color: "var(--sw-ink)" }}>
            Key Insights from This Dataset
          </h2>
          <p className="text-xs" style={{ color: "var(--sw-ink-muted)" }}>
            Calculated live from the loaded customers · click any card to inspect
          </p>
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {summary.insights.map((ins) => (
            <Link
              key={ins.id}
              href={buildCustomerFilterHref(ins.filter_hint)}
              className="glass-panel sw-hover-lift group flex flex-col justify-between p-5 no-underline"
            >
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-base font-semibold" style={{ color: "var(--sw-ink)" }}>
                  {ins.title}
                </h3>
                <span
                  className="shrink-0 rounded-full px-2.5 py-1 text-xs font-bold tabular-nums"
                  style={{ background: "var(--sw-accent-soft)", color: "var(--sw-accent)" }}
                >
                  {ins.metric_value}
                </span>
              </div>
              <p className="mt-2 text-sm leading-relaxed" style={{ color: "var(--sw-ink-secondary)" }}>
                {ins.description}
              </p>
              <div
                className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold"
                style={{ color: "var(--sw-accent)" }}
              >
                <span>Inspect matching customers</span>
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </div>
            </Link>
          ))}
        </div>
      </div>

      {/* Charts Row 1: Risk Breakdown Donut + Tenure */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        <GlassCard className="p-5 lg:col-span-2">
          <h2 className="text-base font-bold" style={{ color: "var(--sw-ink)" }}>
            Customer Risk Breakdown
          </h2>
          <p className="mt-0.5 text-xs" style={{ color: "var(--sw-ink-muted)" }}>
            Share of customers in Low (&lt;30%), Medium (30–59%), and High (60%+) bands.
          </p>
          <div className="relative mt-4 h-[230px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={pieData}
                  dataKey="value"
                  nameKey="name"
                  innerRadius="60%"
                  outerRadius="86%"
                  paddingAngle={3}
                  stroke="none"
                  isAnimationActive={false}
                >
                  {pieData.map((entry) => (
                    <Cell key={entry.level} fill={RISK_COLORS[entry.level]} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value, _name, props) => {
                    const num = Number(value ?? 0);
                    const p = props?.payload as { sharePct?: string; rev?: number } | undefined;
                    return [
                      `${formatNumber(num)} (${p?.sharePct ?? "0"}%) · ${formatCurrency(p?.rev ?? 0)}/mo at risk`,
                      "Customers",
                    ];
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-2xl font-bold tabular-nums" style={{ color: "var(--sw-ink)" }}>
                {formatNumber(summary.total_customers)}
              </span>
              <span className="text-[11px] font-medium" style={{ color: "var(--sw-ink-muted)" }}>
                customers
              </span>
            </div>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {summary.risk_breakdown.map((b) => (
              <Link
                key={b.risk_level}
                href={`/customers?risk=${b.risk_level}`}
                className="glass-subcard flex flex-col items-center p-2.5 text-center no-underline transition-colors hover:border-[var(--sw-accent)]"
              >
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: "var(--sw-ink)" }}>
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ background: RISK_COLORS[b.risk_level] }}
                    aria-hidden="true"
                  />
                  {b.risk_level}
                </span>
                <span className="mt-1 text-base font-bold tabular-nums" style={{ color: "var(--sw-ink)" }}>
                  {formatNumber(b.count)}
                </span>
                <span className="text-[11px]" style={{ color: "var(--sw-ink-muted)" }}>
                  {(b.share * 100).toFixed(1)}%
                </span>
              </Link>
            ))}
          </div>
        </GlassCard>

        <GlassCard className="p-5 lg:col-span-3">
          <h2 className="text-base font-bold" style={{ color: "var(--sw-ink)" }}>
            {chartMetricLabel} by Tenure Group
          </h2>
          <p className="mt-0.5 text-xs" style={{ color: "var(--sw-ink-muted)" }}>
            How churn {hasActual ? "actually occurred" : "risk averages"} based on how many months a customer has stayed.
          </p>
          <div className="mt-4 h-[290px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={tenureData} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--sw-chart-grid)" vertical={false} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} />
                <YAxis
                  unit="%"
                  tickLine={false}
                  axisLine={false}
                  width={46}
                />
                <Tooltip
                  formatter={(value) => [`${value}%`, chartMetricLabel]}
                  labelFormatter={(lbl) => `Tenure: ${lbl}`}
                />
                <Bar dataKey="pct" radius={[10, 10, 4, 4]} maxBarSize={64} isAnimationActive={false}>
                  {tenureData.map((entry, idx) => (
                    <Cell
                      key={entry.label}
                      fill={idx === 0 ? "#f43f5e" : idx === 1 ? "#f59e0b" : "#0284c7"}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>
      </div>

      {/* Charts Row 2: Contract + Payment Method */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <GlassCard className="p-5">
          <h2 className="text-base font-bold" style={{ color: "var(--sw-ink)" }}>
            {chartMetricLabel} by Contract Length
          </h2>
          <p className="mt-0.5 text-xs" style={{ color: "var(--sw-ink-muted)" }}>
            Comparing month-to-month flexibility against one- and two-year plans.
          </p>
          <div className="mt-4 h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={contractData} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--sw-chart-grid)" vertical={false} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} />
                <YAxis unit="%" tickLine={false} axisLine={false} width={46} />
                <Tooltip formatter={(value) => [`${value}%`, chartMetricLabel]} />
                <Bar dataKey="pct" radius={[10, 10, 4, 4]} maxBarSize={72} isAnimationActive={false}>
                  {contractData.map((entry) => (
                    <Cell
                      key={entry.label}
                      fill={
                        entry.label === "Month-to-month"
                          ? "#f43f5e"
                          : entry.label === "One year"
                          ? "#f59e0b"
                          : "#10b981"
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>

        <GlassCard className="p-5">
          <h2 className="text-base font-bold" style={{ color: "var(--sw-ink)" }}>
            {chartMetricLabel} by Payment Method
          </h2>
          <p className="mt-0.5 text-xs" style={{ color: "var(--sw-ink-muted)" }}>
            Sorted highest to lowest so checkout friction stands out immediately.
          </p>
          <div className="mt-4 h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={paymentData}
                layout="vertical"
                margin={{ top: 4, right: 20, left: 10, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="var(--sw-chart-grid)" horizontal={false} />
                <XAxis type="number" unit="%" tickLine={false} axisLine={false} />
                <YAxis
                  type="category"
                  dataKey="label"
                  tickLine={false}
                  axisLine={false}
                  width={136}
                />
                <Tooltip
                  formatter={(value) => [`${value}%`, chartMetricLabel]}
                  labelFormatter={(_, payload) =>
                    String((payload?.[0]?.payload as { fullLabel?: string } | undefined)?.fullLabel ?? "")
                  }
                />
                <Bar dataKey="pct" fill="var(--sw-chart-primary)" radius={[0, 10, 10, 0]} maxBarSize={32} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>
      </div>

      {/* Global Top Risk Drivers + No Time Trend Notice */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        <GlassCard className="p-5 lg:col-span-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-bold" style={{ color: "var(--sw-ink)" }}>
                Top Model Drivers Overall
              </h2>
              <p className="mt-0.5 text-xs" style={{ color: "var(--sw-ink-muted)" }}>
                Mean absolute SHAP log-odds impact (higher means the model leans on it more heavily; not percentage points).
              </p>
            </div>
            <Link href="/model" className="text-xs font-semibold no-underline" style={{ color: "var(--sw-accent)" }}>
              Full model report →
            </Link>
          </div>
          <div className="mt-4 h-[280px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={topDrivers}
                layout="vertical"
                margin={{ top: 4, right: 20, left: 10, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="var(--sw-chart-grid)" horizontal={false} />
                <XAxis type="number" tickLine={false} axisLine={false} />
                <YAxis type="category" dataKey="label" tickLine={false} axisLine={false} width={145} />
                <Tooltip
                  formatter={(value, _n, props) => {
                    const strength = (props?.payload as { strength?: string } | undefined)?.strength ?? "";
                    return [`${Number(value).toFixed(3)} mean |log-odds| (${strength})`, "Impact"];
                  }}
                />
                <Bar dataKey="score" fill="var(--sw-chart-secondary)" radius={[0, 10, 10, 0]} maxBarSize={26} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>

        <GlassCard className="flex flex-col justify-between p-5 lg:col-span-2">
          <div>
            <span
              className="inline-flex h-10 w-10 items-center justify-center rounded-2xl"
              style={{ background: "var(--sw-accent-soft)", color: "var(--sw-accent)" }}
              aria-hidden="true"
            >
              <CalendarOff className="h-5 w-5" />
            </span>
            <h2 className="mt-3 text-base font-bold" style={{ color: "var(--sw-ink)" }}>
              Why there is no monthly trend chart
            </h2>
            <p className="mt-2 text-sm leading-relaxed" style={{ color: "var(--sw-ink-secondary)" }}>
              This dataset is a snapshot of customers and contains no calendar dates (like signup month or cancellation date). StayWise never invents fake timelines.
            </p>
            <p className="mt-3 text-sm leading-relaxed" style={{ color: "var(--sw-ink-secondary)" }}>
              Instead, the tenure chart compares newer customers (0–12 months) against long-term customers (49+ months) as a snapshot.
            </p>
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link href="/predict" className="sw-btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm no-underline">
              Try Predict &amp; Explain
            </Link>
            <Link href="/model" className="sw-btn-secondary inline-flex items-center gap-2 px-4 py-2 text-sm no-underline">
              Check model accuracy
            </Link>
          </div>
        </GlassCard>
      </div>
    </div>
  );
}
