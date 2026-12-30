"use client";

import React, { useCallback, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  RotateCcw,
  ShieldCheck,
  UploadCloud,
} from "lucide-react";
import { getTemplateDownloadUrl, uploadBatchCsv } from "@/lib/api";
import { useDataset } from "@/lib/dataset-context";
import { formatNumber } from "@/lib/utils";
import {
  ErrorPanel,
  GlassCard,
  HowToRead,
  LoadingPanel,
  RiskBadge,
} from "@/components/GlassUI";
import { DataDriftCard, SmartMapperCard } from "@/components/DataAdvancedCards";

export default function DataPage() {
  const {
    schema,
    rows,
    quality,
    errors,
    isUploaded,
    uploadedFilename,
    loading,
    wakingUp,
    error,
    isOffline,
    reload,
    applyUploadedDataset,
    resetToSample,
  } = useDataset();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);

  const handleFile = useCallback(
    async (file: File) => {
      setUploadError(null);
      setUploadSuccess(null);

      if (!file.name.toLowerCase().endsWith(".csv")) {
        setUploadError("Please choose a .csv file.");
        return;
      }
      if (schema && file.size > schema.limits.max_upload_bytes) {
        setUploadError(
          `This file is ${(file.size / (1024 * 1024)).toFixed(1)} MB. Maximum upload size is ${schema.limits.max_upload_mb} MB.`
        );
        return;
      }

      setUploading(true);
      try {
        const res = await uploadBatchCsv(file);
        applyUploadedDataset(res, file.name);
        setUploadSuccess(
          `Loaded and scored ${formatNumber(res.quality.valid_rows_scored)} customer(s) from "${file.name}". All pages now reflect this dataset.`
        );
      } catch (err) {
        setUploadError(
          err instanceof Error ? err.message : "Could not process this CSV file."
        );
      } finally {
        setUploading(false);
        if (fileInputRef.current) fileInputRef.current.value = "";
      }
    },
    [applyUploadedDataset, schema]
  );

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleFile(file);
  };

  if (loading) return <LoadingPanel wakingUp={wakingUp} />;
  if (error || !schema || !quality) {
    return (
      <ErrorPanel
        message={error ?? "Could not load data metadata."}
        isOffline={isOffline}
        onRetry={() => void reload()}
      />
    );
  }

  const previewRows = rows.slice(0, 15);
  const missingEntries = Object.entries(quality.missing_values_by_column);
  const unknownEntries = Object.entries(quality.unknown_categories_by_column);

  return (
    <div className="sw-fade-in space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-3xl font-bold tracking-tight" style={{ color: "var(--sw-ink)" }}>
            Data &amp; Batch Scoring
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed" style={{ color: "var(--sw-ink-secondary)" }}>
            Explore the built-in IBM Telco dataset or upload your own CSV to score up to {formatNumber(schema.limits.max_rows)} customers instantly.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <a
            href={getTemplateDownloadUrl()}
            download="staywise-template.csv"
            className="sw-btn-secondary inline-flex items-center gap-2 px-4 py-2.5 text-sm no-underline"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Download CSV template
          </a>
          {isUploaded ? (
            <button
              type="button"
              onClick={() => {
                setUploadSuccess(null);
                setUploadError(null);
                void resetToSample();
              }}
              className="sw-btn-secondary inline-flex items-center gap-2 px-4 py-2.5 text-sm cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Reset to sample
            </button>
          ) : null}
        </div>
      </div>

      <HowToRead
        points={[
          "Your uploaded CSV is processed purely in memory and never saved to the server. Scored results stay in your browser session.",
          "A Churn column is optional. If it is missing, StayWise still scores every customer and hides actual-churn charts across the app.",
          "Extra columns are safely ignored, leakage columns (like ChurnScore) are excluded, and unfamiliar category names do not crash the model.",
        ]}
      />

      {/* Upload Dropzone */}
      <GlassCard className="p-6">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className="flex flex-col items-center justify-center rounded-[20px] border-2 border-dashed px-6 py-10 text-center transition-colors"
          style={{
            borderColor: dragging ? "var(--sw-accent)" : "var(--sw-input-border)",
            background: dragging ? "var(--sw-accent-soft)" : "var(--sw-glass-bg-subtle)",
          }}
        >
          <span
            className="flex h-12 w-12 items-center justify-center rounded-2xl"
            style={{ background: "var(--sw-accent-soft)", color: "var(--sw-accent)" }}
            aria-hidden="true"
          >
            <UploadCloud className="h-6 w-6" />
          </span>
          <h2 className="mt-3 text-base font-bold" style={{ color: "var(--sw-ink)" }}>
            {uploading ? "Scoring your CSV…" : "Drop a customer CSV file here"}
          </h2>
          <p className="mt-1 max-w-md text-xs leading-relaxed" style={{ color: "var(--sw-ink-muted)" }}>
            CSV format · max {schema.limits.max_upload_mb} MB · max {formatNumber(schema.limits.max_rows)} rows. All pages update automatically once scored.
          </p>

          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            aria-label="Upload customer CSV file"
            className="sr-only"
            id="csv-upload-input"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFile(f);
            }}
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="sw-btn-primary mt-4 inline-flex items-center gap-2 px-5 py-2.5 text-sm cursor-pointer"
          >
            <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
            {uploading ? "Processing…" : "Choose CSV file"}
          </button>

          <p className="mt-3 inline-flex items-center gap-1.5 text-[11px]" style={{ color: "var(--sw-ink-muted)" }}>
            <ShieldCheck className="h-3.5 w-3.5" style={{ color: "var(--sw-low)" }} aria-hidden="true" />
            Privacy-first: uploaded files are never stored on disk.
          </p>
        </div>

        {uploadError ? (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm"
            style={{
              background: "var(--sw-high-bg)",
              borderColor: "var(--sw-high-border)",
              color: "var(--sw-high)",
            }}
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{uploadError}</span>
          </div>
        ) : null}

        {uploadSuccess ? (
          <div
            role="status"
            className="mt-4 flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm"
            style={{
              background: "var(--sw-low-bg)",
              borderColor: "var(--sw-low-border)",
              color: "var(--sw-low)",
            }}
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{uploadSuccess}</span>
          </div>
        ) : null}
      </GlassCard>

      {/* #12 Smart Column Mapper */}
      <SmartMapperCard
        onMapped={(res, filename) => {
          applyUploadedDataset(res, filename);
          setUploadSuccess(
            `Mapped and scored ${formatNumber(res.quality.valid_rows_scored)} customer(s) from "${filename}".`
          );
        }}
      />

      {/* #9 Data Drift Monitor */}
      <DataDriftCard rows={rows} isUploaded={isUploaded} />

      {/* Quality Report + Column Checklist */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <GlassCard className="p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold" style={{ color: "var(--sw-ink)" }}>
              Data Quality Report
            </h2>
            <span
              className="rounded-full px-2.5 py-1 text-xs font-semibold"
              style={{ background: "var(--sw-accent-soft)", color: "var(--sw-accent)" }}
            >
              {isUploaded ? uploadedFilename ?? "Uploaded CSV" : "Sample dataset"}
            </span>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {[
              { label: "Rows received", val: formatNumber(quality.total_rows_received) },
              { label: "Rows scored", val: formatNumber(quality.valid_rows_scored) },
              { label: "Rows skipped", val: formatNumber(quality.skipped_rows) },
              { label: "Duplicates removed", val: formatNumber(quality.duplicate_rows) },
              { label: "Blank TotalCharges fixed", val: formatNumber(quality.blank_total_charges_fixed) },
              {
                label: "Churn column",
                val: quality.has_churn_column
                  ? `Present (${((quality.churn_rate ?? 0) * 100).toFixed(1)}%)`
                  : "Not provided",
              },
            ].map((stat) => (
              <div key={stat.label} className="glass-subcard p-3">
                <p className="text-[11px] font-medium" style={{ color: "var(--sw-ink-muted)" }}>
                  {stat.label}
                </p>
                <p className="mt-1 text-base font-bold tabular-nums" style={{ color: "var(--sw-ink)" }}>
                  {stat.val}
                </p>
              </div>
            ))}
          </div>

          {quality.warnings.length > 0 ? (
            <div className="mt-4 space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--sw-ink-muted)" }}>
                Cleaning notes
              </p>
              <ul className="space-y-1.5 text-xs" style={{ color: "var(--sw-ink-secondary)" }}>
                {quality.warnings.map((w, idx) => (
                  <li key={idx} className="glass-subcard rounded-xl px-3 py-2">
                    {w}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {missingEntries.length > 0 ? (
            <div className="mt-4">
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--sw-ink-muted)" }}>
                Missing values detected (before pipeline imputation)
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {missingEntries.map(([col, cnt]) => (
                  <span key={col} className="glass-subcard rounded-full px-3 py-1 text-xs">
                    {col}: <strong>{cnt}</strong>
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          {unknownEntries.length > 0 ? (
            <div className="mt-4">
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--sw-ink-muted)" }}>
                Unfamiliar category values (safely handled)
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {unknownEntries.map(([col, vals]) => (
                  <span
                    key={col}
                    className="rounded-full border px-3 py-1 text-xs"
                    style={{
                      background: "var(--sw-med-bg)",
                      borderColor: "var(--sw-med-border)",
                      color: "var(--sw-med)",
                    }}
                  >
                    {col}: {vals.join(", ")}
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </GlassCard>

        <GlassCard className="p-5">
          <h2 className="text-base font-bold" style={{ color: "var(--sw-ink)" }}>
            Column Check ({quality.required_columns_present.length}/{schema.feature_columns.length} required features)
          </h2>
          <p className="mt-0.5 text-xs" style={{ color: "var(--sw-ink-muted)" }}>
            All required feature columns found in the active dataset. <code>customerID</code> is kept for reference only and never used for prediction.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {schema.feature_columns.map((col) => {
              const present = quality.required_columns_present.includes(col);
              return (
                <span
                  key={col}
                  className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium"
                  style={{
                    background: present ? "var(--sw-low-bg)" : "var(--sw-high-bg)",
                    borderColor: present ? "var(--sw-low-border)" : "var(--sw-high-border)",
                    color: present ? "var(--sw-low)" : "var(--sw-high)",
                  }}
                >
                  {present ? (
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {col}
                </span>
              );
            })}
          </div>

          {quality.leakage_columns_excluded.length > 0 ? (
            <div className="mt-4">
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--sw-high)" }}>
                Leakage columns excluded
              </p>
              <p className="mt-1 text-xs" style={{ color: "var(--sw-ink-secondary)" }}>
                {quality.leakage_columns_excluded.join(", ")}
              </p>
            </div>
          ) : null}

          {quality.extra_columns.length > 0 ? (
            <div className="mt-4">
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--sw-ink-muted)" }}>
                Extra columns ignored
              </p>
              <p className="mt-1 text-xs" style={{ color: "var(--sw-ink-secondary)" }}>
                {quality.extra_columns.join(", ")}
              </p>
            </div>
          ) : null}
        </GlassCard>
      </div>

      {/* Row errors if any */}
      {errors.length > 0 ? (
        <GlassCard className="p-5">
          <h2 className="text-base font-bold" style={{ color: "var(--sw-high)" }}>
            Skipped Row Errors ({errors.length})
          </h2>
          <div className="sw-table-region mt-3" role="region" aria-label="Skipped row errors" tabIndex={0}>
            <table className="sw-table">
              <thead>
                <tr>
                  <th scope="col">CSV Row</th>
                  <th scope="col">Customer ID</th>
                  <th scope="col">Column</th>
                  <th scope="col">Issue</th>
                </tr>
              </thead>
              <tbody>
                {errors.slice(0, 25).map((err, i) => (
                  <tr key={i}>
                    <td className="tabular-nums">{err.row}</td>
                    <td>{err.customerID ?? "—"}</td>
                    <td>{err.column ?? "—"}</td>
                    <td style={{ color: "var(--sw-high)" }}>{err.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </GlassCard>
      ) : null}

      {/* Data Preview Table */}
      <GlassCard className="p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold" style={{ color: "var(--sw-ink)" }}>
              Data Preview (first {previewRows.length} of {formatNumber(rows.length)} rows)
            </h2>
            <p className="text-xs" style={{ color: "var(--sw-ink-muted)" }}>
              Cleaned values with model scores already attached.
            </p>
          </div>
        </div>
        <div className="sw-table-region" role="region" aria-label="Customer data preview" tabIndex={0}>
          <table className="sw-table">
            <thead>
              <tr>
                <th scope="col">Customer ID</th>
                <th scope="col">Risk</th>
                <th scope="col">Probability</th>
                <th scope="col">Tenure</th>
                <th scope="col">Contract</th>
                <th scope="col">Monthly Bill</th>
                <th scope="col">Total Charges</th>
                <th scope="col">Payment Method</th>
                {quality.has_churn_column ? <th scope="col">Actual Churn</th> : null}
              </tr>
            </thead>
            <tbody>
              {previewRows.map((row) => (
                <tr key={row.customerID}>
                  <th scope="row" className="font-semibold whitespace-nowrap">
                    {row.customerID}
                  </th>
                  <td>
                    <RiskBadge level={row.risk_level} showLabel={false} />
                  </td>
                  <td className="tabular-nums font-medium">{row.probability_pct.toFixed(1)}%</td>
                  <td className="tabular-nums whitespace-nowrap">{row.tenure} mo</td>
                  <td className="whitespace-nowrap">{row.Contract}</td>
                  <td className="tabular-nums">${row.MonthlyCharges.toFixed(2)}</td>
                  <td className="tabular-nums">${row.TotalCharges.toFixed(2)}</td>
                  <td className="whitespace-nowrap">{row.PaymentMethod}</td>
                  {quality.has_churn_column ? (
                    <td>{row.Churn ?? "—"}</td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </GlassCard>
    </div>
  );
}
