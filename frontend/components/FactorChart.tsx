"use client";

import React from "react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import type { FactorExplanation } from "@/lib/types";

export function FactorChart({
  factors,
  maxItems = 10,
}: {
  factors: FactorExplanation[];
  maxItems?: number;
}) {
  const shown = factors.slice(0, maxItems);
  const maxAbs = Math.max(...shown.map((f) => Math.abs(f.shap_value)), 0.01);

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs" style={{ color: "var(--sw-ink-muted)" }}>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: "var(--sw-low)" }} />
          Pushes risk down (toward staying)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: "var(--sw-high)" }} />
          Pushes risk up (toward leaving)
        </span>
      </div>

      <div className="space-y-2">
        {shown.map((f) => {
          const pct = Math.min(100, (Math.abs(f.shap_value) / maxAbs) * 100);
          const isUp = f.direction === "raises_risk";
          const isDown = f.direction === "lowers_risk";
          const barColor = isUp
            ? "var(--sw-high)"
            : isDown
            ? "var(--sw-low)"
            : "var(--sw-ink-muted)";

          return (
            <div
              key={f.feature}
              className="glass-subcard rounded-2xl px-3.5 py-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold" style={{ color: "var(--sw-ink)" }}>
                    {f.label}{" "}
                    <span className="font-normal" style={{ color: "var(--sw-ink-muted)" }}>
                      · {String(f.value)}
                    </span>
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs font-semibold whitespace-nowrap">
                  <span
                    className="inline-flex items-center gap-1 rounded-full px-2 py-0.5"
                    style={{
                      background: isUp
                        ? "var(--sw-high-bg)"
                        : isDown
                        ? "var(--sw-low-bg)"
                        : "var(--sw-chart-grid)",
                      color: barColor,
                    }}
                  >
                    {isUp ? (
                      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : isDown ? (
                      <ArrowDownRight className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {f.strength}{" "}
                    {isUp ? "risk push" : isDown ? "stay push" : "neutral"}
                  </span>
                  <span className="tabular-nums" style={{ color: "var(--sw-ink-muted)" }} title="Grouped SHAP log-odds contribution (not percentage points)">
                    {f.shap_value > 0 ? "+" : ""}
                    {f.shap_value.toFixed(2)} log-odds
                  </span>
                </div>
              </div>

              {/* Diverging center bar */}
              <div className="mt-2 grid grid-cols-2 gap-0.5" aria-hidden="true">
                {/* Left side: lowers risk */}
                <div className="flex justify-end overflow-hidden rounded-l-full h-2.5" style={{ background: "var(--sw-chart-grid)" }}>
                  {isDown ? (
                    <div
                      className="h-full rounded-l-full"
                      style={{
                        width: `${pct}%`,
                        background: "var(--sw-low)",
                        transition: "width 0.35s ease",
                      }}
                    />
                  ) : null}
                </div>
                {/* Right side: raises risk */}
                <div className="flex justify-start overflow-hidden rounded-r-full h-2.5" style={{ background: "var(--sw-chart-grid)" }}>
                  {isUp ? (
                    <div
                      className="h-full rounded-r-full"
                      style={{
                        width: `${pct}%`,
                        background: "var(--sw-high)",
                        transition: "width 0.35s ease",
                      }}
                    />
                  ) : null}
                </div>
              </div>
              <p className="mt-1.5 text-xs" style={{ color: "var(--sw-ink-secondary)" }}>
                {f.plain_text}
              </p>
            </div>
          );
        })}
      </div>

      <p className="text-[11px] leading-relaxed" style={{ color: "var(--sw-ink-muted)" }}>
        Bars show grouped SHAP log-odds contributions — not percentage points. Positive values raise risk; negative values lower risk relative to the average customer.
      </p>
    </div>
  );
}
