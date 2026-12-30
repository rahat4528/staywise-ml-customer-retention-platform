"use client";

import React, { useEffect, useState } from "react";
import { Clock, Scale } from "lucide-react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { getFairnessAudit, getSurvivalCurves } from "@/lib/api";
import type { FairnessAuditResponse, SurvivalResponse } from "@/lib/types";
import { formatNumber } from "@/lib/utils";
import { GlassCard } from "./GlassUI";

const LINE_COLORS = ["#f43f5e", "#f59e0b", "#10b981", "#0284c7", "#8b5cf6"];

export function ChurnTimingAndFairnessCards() {
  const [survival, setSurvival] = useState<SurvivalResponse | null>(null);
  const [fairness, setFairness] = useState<FairnessAuditResponse | null>(null);
  const [view, setView] = useState<"contract" | "payment">("contract");

  useEffect(() => {
    let active = true;
    Promise.all([getSurvivalCurves(), getFairnessAudit()])
      .then(([s, f]) => {
        if (!active) return;
        setSurvival(s);
        setFairness(f);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const activeBlock = survival
    ? view === "contract"
      ? survival.by_contract
      : survival.by_payment_method
    : null;

  return (
    <div className="space-y-5">
      {/* #6 Churn Timing Curves (Kaplan-Meier) */}
      {survival && activeBlock ? (
        <GlassCard className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-bold" style={{ color: "var(--sw-ink)" }}>
                <Clock className="h-4 w-4" style={{ color: "var(--sw-accent)" }} aria-hidden="true" />
                Churn Timing Curves (Kaplan–Meier)
              </h2>
              <p className="mt-0.5 text-xs" style={{ color: "var(--sw-ink-muted)" }}>
                Estimated % of customers still active over months of tenure. Built with <code>lifelines</code>.
              </p>
            </div>
            <div className="flex gap-1.5" role="group" aria-label="Compare timing curves by">
              {(["contract", "payment"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={view === mode}
                  onClick={() => setView(mode)}
                  className="rounded-full border px-3 py-1.5 text-xs font-semibold cursor-pointer"
                  style={{
                    background: view === mode ? "var(--sw-accent)" : "var(--sw-glass-bg-subtle)",
                    borderColor: view === mode ? "var(--sw-accent)" : "var(--sw-glass-border-outer)",
                    color: view === mode ? "var(--sw-accent-ink)" : "var(--sw-ink-secondary)",
                  }}
                >
                  {mode === "contract" ? "By Contract" : "By Payment"}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={activeBlock.curves} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--sw-chart-grid)" />
                <XAxis dataKey="month" unit="m" tickLine={false} />
                <YAxis domain={[0, 100]} unit="%" tickLine={false} width={46} />
                <Tooltip formatter={(val) => [`${val}% still active`, ""]} labelFormatter={(l) => `Month ${l}`} />
                <Legend />
                {activeBlock.summary.map((s, i) => (
                  <Line
                    key={s.group}
                    type="monotone"
                    dataKey={s.group}
                    stroke={LINE_COLORS[i % LINE_COLORS.length]}
                    strokeWidth={2.5}
                    dot={false}
                    isAnimationActive={false}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div className="sw-table-region mt-3" role="region" aria-label="Retention summary by group" tabIndex={0}>
            <table className="sw-table">
              <thead>
                <tr>
                  <th scope="col">Group</th>
                  <th scope="col">Customers</th>
                  <th scope="col">Churned</th>
                  <th scope="col">12-mo retention</th>
                  <th scope="col">24-mo retention</th>
                  <th scope="col">Median months</th>
                </tr>
              </thead>
              <tbody>
                {activeBlock.summary.map((s) => (
                  <tr key={s.group}>
                    <th scope="row" className="font-semibold whitespace-nowrap">{s.group}</th>
                    <td className="tabular-nums">{formatNumber(s.count)}</td>
                    <td className="tabular-nums">{formatNumber(s.churned)}</td>
                    <td className="tabular-nums">{s.retention_12m_pct}%</td>
                    <td className="tabular-nums">{s.retention_24m_pct}%</td>
                    <td className="tabular-nums">{s.median_months ?? "72+"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="mt-3 rounded-2xl border px-3.5 py-2.5 text-xs" style={{ background: "var(--sw-accent-soft)", borderColor: "var(--sw-glass-border-outer)", color: "var(--sw-ink-secondary)" }}>
            {survival.limitation}
          </p>
        </GlassCard>
      ) : null}

      {/* #10 Fairness Check (Fairlearn MetricFrame) */}
      {fairness ? (
        <GlassCard className="p-5">
          <div className="flex items-start gap-2.5">
            <Scale className="mt-0.5 h-5 w-5 shrink-0" style={{ color: "var(--sw-accent)" }} aria-hidden="true" />
            <div>
              <h2 className="text-base font-bold" style={{ color: "var(--sw-ink)" }}>
                Fairness Check (Group Performance Audit)
              </h2>
              <p className="mt-0.5 text-xs" style={{ color: "var(--sw-ink-muted)" }}>
                Compares recall, false alarms, and precision by gender and senior citizen status on the held-out test set using <code>fairlearn</code>.
              </p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-2">
            {Object.entries(fairness.audits).map(([key, audit]) => (
              <div key={key} className="glass-subcard p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold" style={{ color: "var(--sw-ink)" }}>{audit.title}</h3>
                  <span className="text-[11px]" style={{ color: "var(--sw-ink-muted)" }}>
                    Max recall gap: <strong>{audit.recall_gap_pts} pts</strong> · False alarm gap: <strong>{audit.false_alarm_gap_pts} pts</strong>
                  </span>
                </div>
                <div className="sw-table-region mt-3" role="region" aria-label={`Fairness audit by ${audit.title}`} tabIndex={0}>
                  <table className="sw-table">
                    <thead>
                      <tr>
                        <th scope="col">Group</th>
                        <th scope="col">Size</th>
                        <th scope="col">Recall</th>
                        <th scope="col">False alarms</th>
                        <th scope="col">Precision</th>
                      </tr>
                    </thead>
                    <tbody>
                      {audit.groups.map((g) => (
                        <tr key={g.group}>
                          <th scope="row" className="font-semibold">{g.group}</th>
                          <td className="tabular-nums">{formatNumber(g.size)}</td>
                          <td className="tabular-nums">{g.recall_pct}%</td>
                          <td className="tabular-nums">{g.false_alarm_pct}%</td>
                          <td className="tabular-nums">{g.precision_pct}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>

          <p className="mt-3 rounded-2xl border px-3.5 py-2.5 text-xs" style={{ background: "var(--sw-med-bg)", borderColor: "var(--sw-med-border)", color: "var(--sw-ink-secondary)" }}>
            <strong>Important:</strong> {fairness.note}
          </p>
        </GlassCard>
      ) : null}
    </div>
  );
}
