import type { CustomerProfile, ScoredRow } from "./types";

/**
 * Neutralize spreadsheet formula injection (CWE-1236).
 * Prefixes cells starting with =, +, -, @, tab, or CR with a single quote.
 */
export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let str = String(value);
  if (str.length > 0) {
    const first = str[0];
    // Preserve pure numeric negative numbers only when strictly numeric? Safer: quote all leading formula triggers.
    if (
      first === "=" ||
      first === "+" ||
      first === "-" ||
      first === "@" ||
      first === "\t" ||
      first === "\r"
    ) {
      str = `'${str}`;
    }
  }
  // Escape RFC 4180 quotes/commas/newlines
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportScoredRowsToCsv(
  rows: ScoredRow[],
  filename = "staywise-scored-customers.csv"
): void {
  const headers: (keyof ScoredRow)[] = [
    "customerID",
    "probability_pct",
    "risk_level",
    "predicted_churn",
    "revenue_at_risk",
    "Churn",
    "tenure",
    "Contract",
    "MonthlyCharges",
    "TotalCharges",
    "PaymentMethod",
    "InternetService",
    "TechSupport",
    "OnlineSecurity",
    "PaperlessBilling",
    "PhoneService",
    "MultipleLines",
    "OnlineBackup",
    "DeviceProtection",
    "StreamingTV",
    "StreamingMovies",
    "gender",
    "SeniorCitizen",
    "Partner",
    "Dependents",
  ];

  const lines: string[] = [headers.map((h) => sanitizeCsvCell(h)).join(",")];
  for (const row of rows) {
    lines.push(headers.map((h) => sanitizeCsvCell(row[h])).join(","));
  }

  const blob = new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function formatCurrency(value: number, decimals = 0): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: decimals,
    minimumFractionDigits: decimals,
  }).format(value);
}

export function formatPercent(ratio: number, decimals = 1): string {
  return `${(ratio * 100).toFixed(decimals)}%`;
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-US").format(value);
}

export function getTenureGroup(tenure: number): string {
  if (tenure <= 12) return "0-12 mo";
  if (tenure <= 24) return "13-24 mo";
  if (tenure <= 48) return "25-48 mo";
  return "49+ mo";
}

export function validateImpossibleCombos(
  profile: CustomerProfile,
  internetAddons: string[],
  featureLabels: Record<string, string>
): string[] {
  const errors: string[] = [];
  if (profile.InternetService === "No") {
    const bad = internetAddons
      .filter((col) => profile[col as keyof CustomerProfile] === "Yes")
      .map((col) => featureLabels[col] || col);
    if (bad.length > 0) {
      errors.push(
        `Internet service is "No", so these add-ons cannot be "Yes": ${bad.join(", ")}.`
      );
    }
  } else {
    const bad = internetAddons
      .filter(
        (col) => profile[col as keyof CustomerProfile] === "No internet service"
      )
      .map((col) => featureLabels[col] || col);
    if (bad.length > 0) {
      errors.push(
        `Internet service is "${profile.InternetService}", so these add-ons cannot be "No internet service": ${bad.join(", ")}.`
      );
    }
  }

  if (profile.PhoneService === "No" && profile.MultipleLines === "Yes") {
    errors.push(
      'Phone service is "No", so multiple phone lines cannot be "Yes".'
    );
  }
  if (
    profile.PhoneService === "Yes" &&
    profile.MultipleLines === "No phone service"
  ) {
    errors.push(
      'Phone service is "Yes", so multiple phone lines cannot be "No phone service".'
    );
  }
  return errors;
}
