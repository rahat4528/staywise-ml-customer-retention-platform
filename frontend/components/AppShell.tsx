"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  BarChart3,
  Database,
  LayoutDashboard,
  Menu,
  SlidersHorizontal,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { ThemeToggle } from "./ThemeToggle";
import { useDataset } from "@/lib/dataset-context";

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/customers", label: "Customers", icon: Users },
  { href: "/predict", label: "Predict", icon: SlidersHorizontal },
  { href: "/plan", label: "Action Plan", icon: Sparkles },
  { href: "/data", label: "Data", icon: Database },
  { href: "/model", label: "Model", icon: BarChart3 },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { summary, isUploaded, uploadedFilename, resetToSample } = useDataset();

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href);

  return (
    <div className="sw-canvas flex flex-col">
      {/* Top Floating Navigation Bar */}
      <header className="sticky top-0 z-40 px-4 pt-3 pb-2 sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">
          {/* Brand */}
          <Link
            href="/"
            className="glass-pill inline-flex items-center gap-2.5 px-3.5 py-2 pr-4 no-underline"
            style={{ color: "var(--sw-ink)" }}
          >
            <span
              className="flex h-8 w-8 items-center justify-center rounded-full"
              style={{ background: "var(--sw-accent)", color: "var(--sw-accent-ink)" }}
              aria-hidden="true"
            >
              <Activity className="h-4 w-4" strokeWidth={2.5} />
            </span>
            <span className="text-base font-bold tracking-tight">StayWise</span>
          </Link>

          {/* Desktop Navigation Pills */}
          <nav
            aria-label="Primary navigation"
            className="glass-pill hidden items-center gap-1 p-1.5 md:flex"
          >
            {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
              const active = isActive(href);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className="inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-sm font-medium transition-colors no-underline"
                  style={{
                    background: active ? "var(--sw-accent)" : "transparent",
                    color: active ? "var(--sw-accent-ink)" : "var(--sw-ink-secondary)",
                  }}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </Link>
              );
            })}
          </nav>

          {/* Right Controls */}
          <div className="flex items-center gap-2">
            {summary?.is_synthetic ? (
              <span
                className="hidden rounded-full border px-3 py-1.5 text-xs font-semibold sm:inline-flex"
                style={{
                  background: "var(--sw-med-bg)",
                  color: "var(--sw-med)",
                  borderColor: "var(--sw-med-border)",
                }}
              >
                Synthetic data
              </span>
            ) : isUploaded ? (
              <button
                type="button"
                onClick={() => void resetToSample()}
                title="Switch back to IBM Telco sample dataset"
                className="glass-pill hidden items-center gap-1.5 px-3 py-2 text-xs font-semibold cursor-pointer sm:inline-flex"
                style={{ color: "var(--sw-accent)" }}
              >
                <span className="max-w-[140px] truncate">{uploadedFilename ?? "Uploaded CSV"}</span>
                <span style={{ color: "var(--sw-ink-muted)" }}>· Reset</span>
              </button>
            ) : null}

            <ThemeToggle />

            {/* Mobile menu toggle */}
            <button
              type="button"
              onClick={() => setMobileOpen((o) => !o)}
              aria-expanded={mobileOpen}
              aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
              className="glass-pill inline-flex h-10 w-10 items-center justify-center md:hidden cursor-pointer"
              style={{ color: "var(--sw-ink)" }}
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer Menu */}
        {mobileOpen ? (
          <nav
            aria-label="Mobile navigation"
            className="glass-panel-strong mx-auto mt-2 max-w-7xl p-2 md:hidden"
          >
            <div className="flex flex-col gap-1">
              {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
                const active = isActive(href);
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={() => setMobileOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className="flex items-center gap-3 rounded-2xl px-4 py-3 text-sm font-medium no-underline"
                    style={{
                      background: active ? "var(--sw-accent)" : "transparent",
                      color: active ? "var(--sw-accent-ink)" : "var(--sw-ink)",
                    }}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{label}</span>
                  </Link>
                );
              })}
              {isUploaded ? (
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    void resetToSample();
                  }}
                  className="mt-1 rounded-2xl border px-4 py-2.5 text-left text-xs font-semibold cursor-pointer"
                  style={{
                    borderColor: "var(--sw-glass-border-outer)",
                    color: "var(--sw-accent)",
                  }}
                >
                  Reset to sample data ({uploadedFilename ?? "Uploaded CSV"})
                </button>
              ) : null}
            </div>
          </nav>
        ) : null}
      </header>

      {/* Main content */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-4 pb-14 sm:px-6 lg:px-8">
        {children}
      </main>

      {/* Subtle Footer */}
      <footer className="px-4 pb-8 pt-2 sm:px-6 lg:px-8">
        <div
          className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-2 border-t pt-5 text-xs sm:flex-row sm:items-center"
          style={{ borderColor: "var(--sw-glass-border-outer)", color: "var(--sw-ink-muted)" }}
        >
          <p>
            StayWise — Explainable customer churn analytics. Model explanations show historical patterns, not proven causes.
          </p>
          <p>
            Risk bands: Low &lt; 30% · Medium 30–59% · High ≥ 60%
          </p>
        </div>
      </footer>
    </div>
  );
}
