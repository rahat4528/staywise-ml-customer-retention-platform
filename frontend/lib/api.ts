import type {
  BatchScoreResponse,
  CustomerProfile,
  ModelResponse,
  PredictResponse,
  SchemaResponse,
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
