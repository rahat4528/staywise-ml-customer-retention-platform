"use client";

import React, { Suspense, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Search,
  X,
} from "lucide-react";
import { useDataset } from "@/lib/dataset-context";
import type { RiskLevel, ScoredRow } from "@/lib/types";
import {
  exportScoredRowsToCsv,
  formatCurrency,
  formatNumber,
  getTenureGroup,
} from "@/lib/utils";
import {
  EmptyState,
  ErrorPanel,
  GlassCard,
  HowToRead,
  LoadingPanel,
  RiskBadge,
} from "@/components/GlassUI";
import { ExplainDrawer } from "@/components/ExplainDrawer";

type SortKey =
  | "customerID"
  | "probability"
  | "revenue_at_risk"
  | "tenure"
  | "MonthlyCharges"
  | "Contract";

const PAGE_SIZE = 20;

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

function CustomersContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { rows, summary, loading, wakingUp, error, isOffline, reload } = useDataset();

  const initialRisk = (searchParams.get("risk") as RiskLevel | "All") || "All";
  const contractFilter = searchParams.get("Contract") || "";
  const tenureFilter = searchParams.get("tenureGroup") || "";
  const paymentFilter = searchParams.get("PaymentMethod") || "";

  const [search, setSearch] = useState("");
  const [riskFilter, setRiskFilter] = useState<RiskLevel | "All">(
    ["Low", "Medium", "High"].includes(initialRisk) ? initialRisk : "All"
  );
  const [sortKey, setSortKey] = useState<SortKey>("probability");
  const [sortDir, setSortDir] = useState<"ascending" | "descending">("descending");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<ScoredRow | null>(null);
  const [statusMsg, setStatusMsg] = useState("");

  const hasUrlSegmentFilter = Boolean(contractFilter || tenureFilter || paymentFilter);

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = rows.filter((r) => {
      if (riskFilter !== "All" && r.risk_level !== riskFilter) return false;
      if (contractFilter && r.Contract !== contractFilter) return false;
      if (tenureFilter && getTenureGroup(r.tenure) !== tenureFilter) return false;
      if (paymentFilter && r.PaymentMethod !== paymentFilter) return false;
      if (q) {
        const hay = `${r.customerID} ${r.Contract} ${r.PaymentMethod} ${r.InternetService} ${r.risk_level}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const factor = sortDir === "ascending" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sortKey === "customerID" || sortKey === "Contract") {
        return factor * collator.compare(a[sortKey], b[sortKey]);
      }
      return factor * (a[sortKey] - b[sortKey]);
    });
  }, [rows, riskFilter, contractFilter, tenureFilter, paymentFilter, search, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filteredAndSorted.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const handleSort = (key: SortKey) => {
    let nextDir: "ascending" | "descending" = "ascending";
    if (sortKey === key) {
      nextDir = sortDir === "ascending" ? "descending" : "ascending";
    } else if (key === "probability" || key === "revenue_at_risk") {
      nextDir = "descending";
    }
    setSortKey(key);
    setSortDir(nextDir);
    setPage(1);
    setStatusMsg(`Sorted by ${key}, ${nextDir}, ${filteredAndSorted.length} rows`);
  };

  const clearSegmentFilters = () => {
    router.replace("/customers");
    setRiskFilter("All");
    setSearch("");
    setPage(1);
  };

  if (loading) return <LoadingPanel wakingUp={wakingUp} />;
  if (error || !summary) {
    return (
      <ErrorPanel
        message={error ?? "Could not load customers."}
        isOffline={isOffline}
        onRetry={() => void reload()}
      />
    );
  }

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return <ArrowUpDown className="h-3.5 w-3.5 opacity-45" aria-hidden="true" />;
    return sortDir === "ascending" ? (
      <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
    );
  };

  return (
    <div className="sw-fade-in space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-3xl font-bold tracking-tight" style={{ color: "var(--sw-ink)" }}>
            Customers
          </h1>
          <p className="mt-1.5 text-sm" style={{ color: "var(--sw-ink-secondary)" }}>
            Search, filter, and sort scored accounts. Click any customer row to inspect their SHAP explanation and retention ideas.
          </p>
        </div>

        <button
          type="button"
          disabled={filteredAndSorted.length === 0}
          onClick={() => exportScoredRowsToCsv(filteredAndSorted)}
          className="sw-btn-primary inline-flex items-center gap-2 px-5 py-2.5 text-sm cursor-pointer"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          Export scored CSV ({formatNumber(filteredAndSorted.length)})
        </button>
      </div>

      <HowToRead
        points={[
          "By default, customers are sorted by highest predicted churn probability so your highest-priority outreach list sits at the top.",
          "Click any row to open a side panel explaining why the model scored that customer that way.",
          "CSV export protects against spreadsheet formula injection by safely escaping cells that start with =, +, -, or @.",
        ]}
      />

      {/* Search & Filter Bar */}
      <GlassCard className="p-4 sm:p-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="relative flex-1 md:max-w-md">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2"
              style={{ color: "var(--sw-ink-muted)" }}
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search ID, contract, payment, or internet…"
              aria-label="Search customers"
              className="sw-input pl-10"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by risk level">
            {(["All", "High", "Medium", "Low"] as const).map((lvl) => {
              const active = riskFilter === lvl;
              return (
                <button
                  key={lvl}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setRiskFilter(lvl);
                    setPage(1);
                  }}
                  className="rounded-full border px-3.5 py-1.5 text-xs font-semibold cursor-pointer transition-colors"
                  style={{
                    background: active ? "var(--sw-accent)" : "var(--sw-glass-bg-subtle)",
                    borderColor: active ? "var(--sw-accent)" : "var(--sw-glass-border-outer)",
                    color: active ? "var(--sw-accent-ink)" : "var(--sw-ink-secondary)",
                  }}
                >
                  {lvl === "All" ? `All (${formatNumber(rows.length)})` : lvl}
                </button>
              );
            })}
          </div>
        </div>

        {/* Active Insight Segment Filter Chips */}
        {hasUrlSegmentFilter ? (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t pt-3" style={{ borderColor: "var(--sw-glass-border-outer)" }}>
            <span className="text-xs font-medium" style={{ color: "var(--sw-ink-muted)" }}>
              Active filter:
            </span>
            {contractFilter ? (
              <span className="glass-subcard rounded-full px-3 py-1 text-xs font-semibold">
                Contract: {contractFilter}
              </span>
            ) : null}
            {tenureFilter ? (
              <span className="glass-subcard rounded-full px-3 py-1 text-xs font-semibold">
                Tenure: {tenureFilter}
              </span>
            ) : null}
            {paymentFilter ? (
              <span className="glass-subcard rounded-full px-3 py-1 text-xs font-semibold">
                Payment: {paymentFilter}
              </span>
            ) : null}
            <button
              type="button"
              onClick={clearSegmentFilters}
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold cursor-pointer"
              style={{ color: "var(--sw-high)" }}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Clear filters
            </button>
          </div>
        ) : null}
      </GlassCard>

      {/* Screen reader status */}
      <div role="status" aria-live="polite" className="sr-only-live">
        {statusMsg}
      </div>

      {/* Table */}
      <GlassCard className="overflow-hidden">
        {pageRows.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No matching customers"
              description="Try loosening your search text or clearing active filters."
              action={
                <button type="button" onClick={clearSegmentFilters} className="sw-btn-secondary px-4 py-2 text-sm cursor-pointer">
                  Reset filters
                </button>
              }
            />
          </div>
        ) : (
          <>
            <div
              className="sw-table-region"
              role="region"
              aria-labelledby="customers-table-caption"
              tabIndex={0}
            >
              <table className="sw-table">
                <caption id="customers-table-caption" className="sr-only-live">
                  Scored customer churn risk directory
                </caption>
                <thead>
                  <tr>
                    <th scope="col" aria-sort={sortKey === "customerID" ? sortDir : undefined}>
                      <button
                        type="button"
                        onClick={() => handleSort("customerID")}
                        className="sw-sort-btn"
                      >
                        Customer ID {renderSortIcon("customerID")}
                      </button>
                    </th>
                    <th scope="col" aria-sort={sortKey === "probability" ? sortDir : undefined}>
                      <button
                        type="button"
                        onClick={() => handleSort("probability")}
                        className="sw-sort-btn"
                      >
                        Churn risk {renderSortIcon("probability")}
                      </button>
                    </th>
                    <th scope="col">Band</th>
                    <th scope="col" aria-sort={sortKey === "revenue_at_risk" ? sortDir : undefined}>
                      <button
                        type="button"
                        onClick={() => handleSort("revenue_at_risk")}
                        className="sw-sort-btn"
                      >
                        Rev. at risk {renderSortIcon("revenue_at_risk")}
                      </button>
                    </th>
                    <th scope="col" aria-sort={sortKey === "tenure" ? sortDir : undefined}>
                      <button
                        type="button"
                        onClick={() => handleSort("tenure")}
                        className="sw-sort-btn"
                      >
                        Tenure {renderSortIcon("tenure")}
                      </button>
                    </th>
                    <th scope="col" aria-sort={sortKey === "Contract" ? sortDir : undefined}>
                      <button
                        type="button"
                        onClick={() => handleSort("Contract")}
                        className="sw-sort-btn"
                      >
                        Contract {renderSortIcon("Contract")}
                      </button>
                    </th>
                    <th scope="col" aria-sort={sortKey === "MonthlyCharges" ? sortDir : undefined}>
                      <button
                        type="button"
                        onClick={() => handleSort("MonthlyCharges")}
                        className="sw-sort-btn"
                      >
                        Monthly bill {renderSortIcon("MonthlyCharges")}
                      </button>
                    </th>
                    <th scope="col">Payment</th>
                    {summary.has_actual_churn ? <th scope="col">Actual</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((row) => (
                    <tr
                      key={row.customerID}
                      onClick={() => setSelected(row)}
                      className="cursor-pointer"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSelected(row);
                        }
                      }}
                    >
                      <th scope="row" className="font-semibold whitespace-nowrap" style={{ color: "var(--sw-accent)" }}>
                        {row.customerID}
                      </th>
                      <td className="tabular-nums font-bold">{row.probability_pct.toFixed(1)}%</td>
                      <td>
                        <RiskBadge level={row.risk_level} showLabel={false} />
                      </td>
                      <td className="tabular-nums font-medium">{formatCurrency(row.revenue_at_risk, 2)}</td>
                      <td className="tabular-nums whitespace-nowrap">{row.tenure} mo</td>
                      <td className="whitespace-nowrap">{row.Contract}</td>
                      <td className="tabular-nums">{formatCurrency(row.MonthlyCharges, 2)}</td>
                      <td className="whitespace-nowrap text-xs" style={{ color: "var(--sw-ink-secondary)" }}>
                        {row.PaymentMethod}
                      </td>
                      {summary.has_actual_churn ? (
                        <td className="text-xs font-medium">
                          {row.Churn === "Yes" ? (
                            <span style={{ color: "var(--sw-high)" }}>Left</span>
                          ) : row.Churn === "No" ? (
                            <span style={{ color: "var(--sw-low)" }}>Stayed</span>
                          ) : (
                            "—"
                          )}
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            <div
              className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3.5 text-xs"
              style={{ borderColor: "var(--sw-glass-border-outer)", color: "var(--sw-ink-secondary)" }}
            >
              <p>
                Showing{" "}
                <strong>
                  {formatNumber((safePage - 1) * PAGE_SIZE + 1)}–
                  {formatNumber(Math.min(safePage * PAGE_SIZE, filteredAndSorted.length))}
                </strong>{" "}
                of <strong>{formatNumber(filteredAndSorted.length)}</strong> customers
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="sw-btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-xs cursor-pointer disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Prev
                </button>
                <span className="tabular-nums font-semibold">
                  Page {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="sw-btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-xs cursor-pointer disabled:opacity-40"
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </>
        )}
      </GlassCard>

      <ExplainDrawer customer={selected} onClose={() => setSelected(null)} />
    </div>
  );
}

export default function CustomersPage() {
  return (
    <Suspense fallback={<LoadingPanel message="Loading customers..." />}>
      <CustomersContent />
    </Suspense>
  );
}
