import type {
  BatchScoreResponse,
  BudgetOptimizeResponse,
  CampaignAnalyzeResponse,
  CampaignSplitResponse,
  ClustersResponse,
  CustomerProfile,
  DriftResponse,
  FairnessAuditResponse,
  MapperSuggestResponse,
  ModelResponse,
  PredictResponse,
  ScenarioResponse,
  SchemaResponse,
  SmallestChangeResult,
  SurvivalResponse,
} from "./types";

export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000"
).replace(/\/+$/, "");

export class ApiError extends Error {
  status: number;
  details?: unknown;
  isOffline: boolean;

  constructor(message: string, status = 0, details?: unknown, isOffline = false) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
    this.isOffline = isOffline;
  }
}

async function fetchJson<T>(
  path: string,
  options: RequestInit = {},
  timeoutMs = 30000
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      signal: controller.signal,
    });

    if (!res.ok) {
      let message = `Request failed (${res.status})`;
      let details: unknown;
      try {
        const body = await res.json();
        if (typeof body?.detail === "string") {
          message = body.detail;
        } else if (Array.isArray(body?.detail) && body.detail[0]?.msg) {
          message = body.detail[0].msg;
        }
        details = body?.details;
      } catch {
        // Ignore JSON parse failure
      }
      throw new ApiError(message, res.status, details, false);
    }

    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new ApiError(
        "The server is taking too long to respond. It may be waking up from sleep — please try again in a moment.",
        0,
        undefined,
        true
      );
    }
    throw new ApiError(
      "Could not reach the StayWise API server. Check that the backend is running or try again shortly.",
      0,
      undefined,
      true
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function getHealth(): Promise<{ status: string }> {
  return fetchJson("/health", { cache: "no-store" }, 15000);
}

export async function getSchema(): Promise<SchemaResponse> {
  return fetchJson<SchemaResponse>("/api/schema", { cache: "no-store" });
}

export async function getSampleData(): Promise<BatchScoreResponse> {
  return fetchJson<BatchScoreResponse>("/api/sample", { cache: "no-store" }, 45000);
}

export async function getModelInfo(): Promise<ModelResponse> {
  return fetchJson<ModelResponse>("/api/model", { cache: "no-store" });
}

export async function predictCustomer(
  profile: CustomerProfile
): Promise<PredictResponse> {
  return fetchJson<PredictResponse>("/api/predict", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
}

export async function uploadBatchCsv(file: File): Promise<BatchScoreResponse> {
  const formData = new FormData();
  formData.append("file", file);
  return fetchJson<BatchScoreResponse>(
    "/api/score-batch",
    {
      method: "POST",
      body: formData,
    },
    60000
  );
}

export function getTemplateDownloadUrl(): string {
  return `${API_BASE_URL}/api/sample/template`;
}

// --- Advanced 12-Feature Endpoints ---
export async function findSmallestChange(
  profile: CustomerProfile,
  priceDeltas?: Record<string, Record<string, number>>,
  maxChanges = 3
): Promise<SmallestChangeResult> {
  return fetchJson<SmallestChangeResult>("/api/smallest-change", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      profile,
      price_deltas: priceDeltas ?? null,
      max_changes: maxChanges,
    }),
  });
}

export async function optimizeBudget(payload: {
  budget: number;
  offer_cost: number;
  success_rate: number;
  months_kept: number;
  min_risk_level: string;
  rows?: CustomerProfile[] | null;
}): Promise<BudgetOptimizeResponse> {
  return fetchJson<BudgetOptimizeResponse>("/api/budget-optimize", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function createCampaignSplit(payload: {
  sample_size: number;
  seed: number;
  risk_filter: string;
  rows?: CustomerProfile[] | null;
}): Promise<CampaignSplitResponse> {
  return fetchJson<CampaignSplitResponse>("/api/campaign/split", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function analyzeCampaignCsv(file: File): Promise<CampaignAnalyzeResponse> {
  const formData = new FormData();
  formData.append("file", file);
  return fetchJson<CampaignAnalyzeResponse>("/api/campaign/analyze", {
    method: "POST",
    body: formData,
  });
}

export async function getCampaignDemo(): Promise<CampaignAnalyzeResponse> {
  return fetchJson<CampaignAnalyzeResponse>("/api/campaign/demo");
}

export async function getReasonClusters(payload: {
  min_risk_level: string;
  rows?: CustomerProfile[] | null;
}): Promise<ClustersResponse> {
  return fetchJson<ClustersResponse>("/api/clusters", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function getSurvivalCurves(): Promise<SurvivalResponse> {
  return fetchJson<SurvivalResponse>("/api/survival");
}

export async function getDataDrift(rows?: CustomerProfile[] | null): Promise<DriftResponse> {
  return fetchJson<DriftResponse>("/api/drift", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rows: rows ?? null }),
  });
}

export async function getFairnessAudit(): Promise<FairnessAuditResponse> {
  return fetchJson<FairnessAuditResponse>("/api/fairness");
}

export async function runScenario(payload: {
  filter_contract?: string;
  filter_risk?: string;
  filter_internet?: string;
  filter_payment?: string;
  change_feature: string;
  change_value: string;
  adoption_rate: number;
  price_delta?: number | null;
  rows?: CustomerProfile[] | null;
}): Promise<ScenarioResponse> {
  return fetchJson<ScenarioResponse>("/api/scenario", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function suggestCsvMapping(file: File): Promise<MapperSuggestResponse> {
  const formData = new FormData();
  formData.append("file", file);
  return fetchJson<MapperSuggestResponse>("/api/mapper/suggest", {
    method: "POST",
    body: formData,
  });
}

export async function applyCsvMapping(
  file: File,
  columnMap: Record<string, string>,
  valueMap: Record<string, Record<string, string>>
): Promise<BatchScoreResponse> {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("column_map_json", JSON.stringify(columnMap));
  formData.append("value_map_json", JSON.stringify(valueMap));
  return fetchJson<BatchScoreResponse>("/api/mapper/apply", {
    method: "POST",
    body: formData,
  });
}
