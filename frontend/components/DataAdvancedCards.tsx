"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Columns3, Activity } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { applyCsvMapping, getDataDrift, suggestCsvMapping } from "@/lib/api";
import type {
  BatchScoreResponse,
  CustomerProfile,
  DriftResponse,
  MapperSuggestResponse,
} from "@/lib/types";
import { GlassCard } from "./GlassUI";

export function SmartMapperCard({
  onMapped,
}: {
  onMapped: (res: BatchScoreResponse, filename: string) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [suggest, setSuggest] = useState<MapperSuggestResponse | null>(null);
  const [colMap, setColMap] = useState<Record<string, string>>({});
  const [valMap, setValMap] = useState<Record<string, Record<string, string>>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const pickFile = async (f: File) => {
    setErr(null);
    setSuggest(null);
    setFile(f);
    setBusy(true);
    try {
      const s = await suggestCsvMapping(f);
      setSuggest(s);
      const initial: Record<string, string> = {};
      for (const [k, v] of Object.entries(s.suggested_column_map)) {
        if (v) initial[k] = v;
      }
      setColMap(initial);
      setValMap(s.suggested_value_map);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not analyze CSV headers.");
    } finally {
      setBusy(false);
    }
  };

  // Validate missing / duplicate mappings client-side as well as server-side
  const validationErrors: string[] = [];
  if (suggest) {
    const used = new Map<string, string>();
    for (const [tgt, src] of Object.entries(colMap)) {
      if (!src) continue;
      if (used.has(src)) {
        validationErrors.push(`Duplicate source column "${src}" mapped to both ${used.get(src)} and ${tgt}.`);
      }
      used.set(src, tgt);
    }
    const missing = suggest.required_targets.filter((t) => !colMap[t]);
    if (missing.length > 0) {
      validationErrors.push(`Missing required mapping(s): ${missing.join(", ")}.`);
    }
  }

  const handleConfirm = async () => {
    if (!file || validationErrors.length > 0) return;
    setBusy(true);
    setErr(null);
    try {
      const res = await applyCsvMapping(file, colMap, valMap);
      onMapped(res, file.name);
      setSuggest(null);
      setFile(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not apply column mapping.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <GlassCard className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold" style={{ color: "var(--sw-ink)" }}>
            <Columns3 className="h-4 w-4" style={{ color: "var(--sw-accent)" }} aria-hidden="true" />
            Smart Column Mapper (for non-standard CSVs)
          </h2>
          <p className="mt-0.5 text-xs" style={{ color: "var(--sw-ink-muted)" }}>
            Upload a file with different column or category names. StayWise suggests matches using Python difflib — confirm before scoring.
          </p>
        </div>
        <label className="sw-btn-secondary inline-flex items-center gap-2 px-4 py-2 text-xs cursor-pointer">
          {busy ? "Reading…" : "Upload messy CSV"}
          <input
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void pickFile(f);
              e.target.value = "";
            }}
          />
        </label>
      </div>

      {err ? (
        <p className="mt-3 flex items-center gap-1.5 text-xs" style={{ color: "var(--sw-high)" }}>
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          {err}
        </p>
      ) : null}

      {suggest ? (
        <div className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {[...suggest.required_targets, ...suggest.optional_targets].map((tgt) => {
              const isReq = suggest.required_targets.includes(tgt);
              return (
                <label key={tgt} className="glass-subcard flex flex-col gap-1 p-2.5 text-xs">
                  <span className="font-semibold" style={{ color: "var(--sw-ink)" }}>
                    {tgt} {isReq ? <span style={{ color: "var(--sw-high)" }}>*</span> : <span style={{ color: "var(--sw-ink-muted)" }}>(optional)</span>}
                  </span>
                  <select
                    value={colMap[tgt] ?? ""}
                    onChange={(e) =>
                      setColMap((prev) => ({ ...prev, [tgt]: e.target.value }))
                    }
                    className="sw-input py-1.5 text-xs"
                  >
                    <option value="">— Not mapped —</option>
                    {suggest.source_columns.map((sc) => (
                      <option key={sc} value={sc}>{sc}</option>
                    ))}
                  </select>
                </label>
              );
            })}
          </div>

          {validationErrors.length > 0 ? (
            <div className="rounded-2xl border px-3.5 py-2.5 text-xs space-y-1" style={{ background: "var(--sw-high-bg)", borderColor: "var(--sw-high-border)", color: "var(--sw-high)" }}>
              {validationErrors.map((v, i) => <p key={i}>{v}</p>)}
            </div>
          ) : (
            <p className="flex items-center gap-1.5 text-xs font-medium" style={{ color: "var(--sw-low)" }}>
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              All required columns mapped with no duplicates.
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || validationErrors.length > 0}
              onClick={() => void handleConfirm()}
              className="sw-btn-primary px-5 py-2 text-xs cursor-pointer"
            >
              Confirm mapping &amp; score CSV
            </button>
            <button
              type="button"
              onClick={() => { setSuggest(null); setFile(null); setErr(null); }}
              className="sw-btn-secondary px-4 py-2 text-xs cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}
    </GlassCard>
  );
}

export function DataDriftCard({
  rows,
  isUploaded,
}: {
  rows: CustomerProfile[];
  isUploaded: boolean;
}) {
  const [drift, setDrift] = useState<DriftResponse | null>(null);

  useEffect(() => {
    let active = true;
    const payload = isUploaded && rows.length > 0 ? rows : null;
    getDataDrift(payload)
      .then((res) => {
        if (active) setDrift(res);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [rows, isUploaded]);

  if (!drift) return null;

  const chartData = drift.columns.slice(0, 10).map((c) => ({
    label: c.label.replace(" add-on", ""),
    psi: c.psi,
    status: c.status,
  }));

  return (
    <GlassCard className="p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold" style={{ color: "var(--sw-ink)" }}>
            <Activity className="h-4 w-4" style={{ color: "var(--sw-accent)" }} aria-hidden="true" />
            Data Drift Monitor (Population Stability Index)
          </h2>
          <p className="mt-0.5 text-xs" style={{ color: "var(--sw-ink-muted)" }}>
            {drift.note}
          </p>
        </div>
        <span
          className="rounded-full border px-3 py-1 text-xs font-semibold"
          style={{
            background:
              drift.overall_status === "changed"
                ? "var(--sw-high-bg)"
                : drift.overall_status === "watch" || drift.overall_status === "insufficient_data"
                ? "var(--sw-med-bg)"
                : "var(--sw-low-bg)",
            borderColor:
              drift.overall_status === "changed"
                ? "var(--sw-high-border)"
                : drift.overall_status === "watch" || drift.overall_status === "insufficient_data"
                ? "var(--sw-med-border)"
                : "var(--sw-low-border)",
            color:
              drift.overall_status === "changed"
                ? "var(--sw-high)"
                : drift.overall_status === "watch" || drift.overall_status === "insufficient_data"
                ? "var(--sw-med)"
                : "var(--sw-low)",
          }}
        >
          {drift.overall_status === "insufficient_data"
            ? `Low sample (${drift.rows_checked} rows)`
            : `${drift.stable_count} stable · ${drift.watch_count} watch · ${drift.changed_count} changed`}
        </span>
      </div>

      <div className="mt-4 h-[230px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chartData} layout="vertical" margin={{ top: 4, right: 20, left: 10, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--sw-chart-grid)" horizontal={false} />
            <XAxis type="number" tickLine={false} axisLine={false} />
            <YAxis type="category" dataKey="label" tickLine={false} axisLine={false} width={145} />
            <ReferenceLine x={0.1} stroke="#f59e0b" strokeDasharray="4 4" />
            <ReferenceLine x={0.25} stroke="#f43f5e" strokeDasharray="4 4" />
            <Tooltip formatter={(val) => [Number(val).toFixed(4), "PSI"]} />
            <Bar dataKey="psi" radius={[0, 8, 8, 0]} maxBarSize={20} isAnimationActive={false}>
              {chartData.map((entry) => (
                <Cell
                  key={entry.label}
                  fill={entry.status === "changed" ? "#f43f5e" : entry.status === "watch" ? "#f59e0b" : "#10b981"}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-1 text-[11px]" style={{ color: "var(--sw-ink-muted)" }}>
        Thresholds: Stable &lt; 0.10 · Watch 0.10–0.24 · Changed 0.25+ (minimum {drift.min_rows_required} rows recommended).
      </p>
    </GlassCard>
  );
}
