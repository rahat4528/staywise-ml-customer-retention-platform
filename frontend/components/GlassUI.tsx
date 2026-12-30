"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Info,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  WifiOff,
} from "lucide-react";
import type { RiskLevel } from "@/lib/types";

export function GlassCard({
  children,
  className = "",
  strong = false,
}: {
  children: React.ReactNode;
  className?: string;
  strong?: boolean;
}) {
  return (
    <section
      className={`${strong ? "glass-panel-strong" : "glass-panel"} ${className}`}
    >
      {children}
    </section>
  );
}

export function RiskBadge({
  level,
  showLabel = true,
  className = "",
}: {
  level: RiskLevel;
  showLabel?: boolean;
  className?: string;
}) {
  const styles =
    level === "High"
      ? {
          color: "var(--sw-high)",
          background: "var(--sw-high-bg)",
          borderColor: "var(--sw-high-border)",
          Icon: ShieldAlert,
          text: "High risk",
        }
      : level === "Medium"
      ? {
          color: "var(--sw-med)",
          background: "var(--sw-med-bg)",
          borderColor: "var(--sw-med-border)",
          Icon: AlertTriangle,
          text: "Medium risk",
        }
      : {
          color: "var(--sw-low)",
          background: "var(--sw-low-bg)",
          borderColor: "var(--sw-low-border)",
          Icon: ShieldCheck,
          text: "Low risk",
        };

  const Icon = styles.Icon;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${className}`}
      style={{
        color: styles.color,
        backgroundColor: styles.background,
        borderColor: styles.borderColor,
      }}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{showLabel ? styles.text : level}</span>
    </span>
  );
}

export function MetricCard({
  label,
  value,
  subtitle,
  icon,
  tone = "default",
}: {
  label: string;
  value: string;
  subtitle?: string;
  icon?: React.ReactNode;
  tone?: "default" | "high" | "low" | "accent";
}) {
  const valueColor =
    tone === "high"
      ? "var(--sw-high)"
      : tone === "low"
      ? "var(--sw-low)"
      : tone === "accent"
      ? "var(--sw-accent)"
      : "var(--sw-ink)";

  return (
    <div className="glass-panel sw-hover-lift flex flex-col justify-between p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-semibold tracking-wider uppercase" style={{ color: "var(--sw-ink-muted)" }}>
          {label}
        </p>
        {icon ? (
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl"
            style={{ background: "var(--sw-accent-soft)", color: valueColor }}
            aria-hidden="true"
          >
            {icon}
          </span>
        ) : null}
      </div>
      <div className="mt-3">
        <p className="text-3xl font-bold tracking-tight tabular-nums" style={{ color: valueColor }}>
          {value}
        </p>
        {subtitle ? (
          <p className="mt-1.5 text-xs leading-relaxed" style={{ color: "var(--sw-ink-secondary)" }}>
            {subtitle}
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function HowToRead({
  title = "How to read this page",
  points,
  defaultOpen = false,
}: {
  title?: string;
  points: string[];
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="glass-subcard overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-semibold"
        style={{ color: "var(--sw-ink)" }}
      >
        <span className="inline-flex items-center gap-2">
          <Info className="h-4 w-4 shrink-0" style={{ color: "var(--sw-accent)" }} aria-hidden="true" />
          {title}
        </span>
        <ChevronDown
          className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`}
          style={{ color: "var(--sw-ink-muted)" }}
          aria-hidden="true"
        />
      </button>
      {open ? (
        <div
          className="border-t px-4 py-3 text-sm leading-relaxed"
          style={{ borderColor: "var(--sw-glass-border-outer)", color: "var(--sw-ink-secondary)" }}
        >
          <ul className="list-disc space-y-1.5 pl-5">
            {points.map((pt, i) => (
              <li key={i}>{pt}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

export function LoadingPanel({
  message = "Loading StayWise analytics...",
  wakingUp = false,
}: {
  message?: string;
  wakingUp?: boolean;
}) {
  return (
    <div className="glass-panel flex flex-col items-center justify-center px-6 py-16 text-center">
      <div
        className="h-10 w-10 animate-spin rounded-full border-[3px] border-t-transparent"
        style={{ borderColor: "var(--sw-accent-soft)", borderTopColor: "var(--sw-accent)" }}
        role="status"
        aria-label="Loading"
      />
      <p className="mt-4 text-base font-semibold" style={{ color: "var(--sw-ink)" }}>
        {wakingUp ? "Waking up the server…" : message}
      </p>
      <p className="mt-1.5 max-w-md text-sm" style={{ color: "var(--sw-ink-muted)" }}>
        {wakingUp
          ? "The free-tier backend sleeps after inactivity and can take up to 30–50 seconds to start back up. Thanks for waiting!"
          : "Preparing customer scores, churn drivers, and visual summaries."}
      </p>
    </div>
  );
}

export function ErrorPanel({
  message,
  isOffline = false,
  onRetry,
}: {
  message: string;
  isOffline?: boolean;
  onRetry?: () => void;
}) {
  return (
    <div className="glass-panel flex flex-col items-center justify-center px-6 py-14 text-center">
      <span
        className="flex h-12 w-12 items-center justify-center rounded-2xl"
        style={{ background: "var(--sw-high-bg)", color: "var(--sw-high)" }}
        aria-hidden="true"
      >
        {isOffline ? <WifiOff className="h-6 w-6" /> : <AlertTriangle className="h-6 w-6" />}
      </span>
      <h2 className="mt-4 text-lg font-semibold" style={{ color: "var(--sw-ink)" }}>
        {isOffline ? "API server is currently unreachable" : "Something went wrong"}
      </h2>
      <p className="mt-2 max-w-lg text-sm leading-relaxed" style={{ color: "var(--sw-ink-secondary)" }}>
        {message}
      </p>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="sw-btn-primary mt-5 inline-flex items-center gap-2 px-5 py-2.5 text-sm cursor-pointer"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Try again
        </button>
      ) : null}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="glass-subcard flex flex-col items-center justify-center px-6 py-12 text-center">
      <CheckCircle2 className="h-8 w-8" style={{ color: "var(--sw-ink-muted)" }} aria-hidden="true" />
      <h3 className="mt-3 text-base font-semibold" style={{ color: "var(--sw-ink)" }}>
        {title}
      </h3>
      <p className="mt-1 max-w-md text-sm" style={{ color: "var(--sw-ink-muted)" }}>
        {description}
      </p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function RiskGauge({
  probabilityPct,
  riskLevel,
  label = "Predicted chance of leaving",
}: {
  probabilityPct: number;
  riskLevel: RiskLevel;
  label?: string;
}) {
  const clamped = Math.max(0, Math.min(100, probabilityPct));
  const radius = 78;
  const stroke = 14;
  const circumference = Math.PI * radius; // semicircle
  const dashOffset = circumference * (1 - clamped / 100);

  const color =
    riskLevel === "High"
      ? "var(--sw-high)"
      : riskLevel === "Medium"
      ? "var(--sw-med)"
      : "var(--sw-low)";

  return (
    <div className="flex flex-col items-center">
      <div className="relative flex w-full max-w-[230px] flex-col items-center">
        <svg viewBox="0 0 200 116" className="h-auto w-full overflow-visible" role="img" aria-label={`${clamped.toFixed(1)}% churn probability, ${riskLevel} risk`}>
          {/* Track */}
          <path
            d="M 22 98 A 78 78 0 0 1 178 98"
            fill="none"
            stroke="var(--sw-chart-grid)"
            strokeWidth={stroke}
            strokeLinecap="round"
          />
          {/* Progress */}
          <path
            d="M 22 98 A 78 78 0 0 1 178 98"
            fill="none"
            stroke={color}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            style={{ transition: "stroke-dashoffset 0.45s cubic-bezier(0.22, 1, 0.36, 1)" }}
          />
          {/* Tick markers at 30% and 60% */}
          <text x="16" y="114" fontSize="10" fill="var(--sw-ink-muted)" textAnchor="middle">
            0%
          </text>
          <text x="100" y="12" fontSize="10" fill="var(--sw-ink-muted)" textAnchor="middle">
            50%
          </text>
          <text x="184" y="114" fontSize="10" fill="var(--sw-ink-muted)" textAnchor="middle">
            100%
          </text>
        </svg>
        <div className="-mt-12 flex flex-col items-center text-center">
          <span className="text-4xl font-bold tracking-tight tabular-nums" style={{ color }}>
            {clamped.toFixed(1)}%
          </span>
          <span className="mt-1 text-xs font-medium" style={{ color: "var(--sw-ink-muted)" }}>
            {label}
          </span>
        </div>
      </div>
    </div>
  );
}
