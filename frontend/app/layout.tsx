import React from "react";
import type { Metadata } from "next";
import "./globals.css";
import { DatasetProvider } from "@/lib/dataset-context";
import { AppShell } from "@/components/AppShell";
import { ThemeHeadScript } from "@/lib/meta";

export const metadata: Metadata = {
  title: "StayWise — Explainable Customer Churn Analytics",
  description:
    "Understand which customers are at risk of leaving, why, and what retention ideas to test next.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <ThemeHeadScript />
      </head>
      <body>
        <DatasetProvider>
          <AppShell>{children}</AppShell>
        </DatasetProvider>
      </body>
    </html>
  );
}
