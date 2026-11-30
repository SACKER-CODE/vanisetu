import type { HealthResponse } from "../types";

export const API_BASE_URL: string =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "http://localhost:8000";

/** Error carrying a human-readable message the UI can show and speak. */
export class ApiError extends Error {
  readonly status: string;
  constructor(message: string, status = "failed") {
    super(message);
    this.status = status;
  }
}

const UNREACHABLE = "The VaaniSetu server can't be reached. Check your connection and try again.";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, init);
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError(UNREACHABLE, "failed");
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* non-JSON body */
  }
  if (!res.ok) {
    const b = body as { message?: string; status?: string } | null;
    throw new ApiError(b?.message ?? `Request failed (${res.status}).`, b?.status ?? "failed");
  }
  return body as T;
}

export function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return request<HealthResponse>("/api/health", { signal });
}

export function createCall(): Promise<{ code: string }> {
  return request<{ code: string }>("/api/calls", { method: "POST" });
}

export function fetchToken(code: string, displayName: string): Promise<{ token: string; livekit_url: string }> {
  return request(`/api/calls/${encodeURIComponent(code)}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ display_name: displayName }),
  });
}
