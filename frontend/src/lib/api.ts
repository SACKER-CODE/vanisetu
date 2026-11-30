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

export type ProviderStatus =
  | "success"
  | "partial"
  | "low_confidence"
  | "failed"
  | "unsupported"
  | "cancelled"
  | "not_configured";

export type SttResponse = { status: ProviderStatus; text: string; language_code: string | null; message?: string | null };
export type TranslateResponse = {
  status: ProviderStatus;
  original_text: string;
  translated_text?: string | null;
  source_language_code: string;
  target_language_code: string;
  message?: string | null;
};
export type TtsResponse = {
  status: ProviderStatus;
  audio_base64?: string | null;
  mime_type?: string | null;
  message?: string | null;
};

export function postStt(audio: Blob, languageCode: string, signal?: AbortSignal): Promise<SttResponse> {
  const form = new FormData();
  form.append("audio", audio, "speech.wav");
  form.append("language_code", languageCode);
  return request<SttResponse>("/api/stt", { method: "POST", body: form, signal });
}

export function postTranslate(
  text: string,
  source: string,
  target: string,
  signal?: AbortSignal,
): Promise<TranslateResponse> {
  return request<TranslateResponse>("/api/translate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, source_language_code: source, target_language_code: target }),
    signal,
  });
}

export function postTts(text: string, languageCode: string, pace: number, signal?: AbortSignal): Promise<TtsResponse> {
  return request<TtsResponse>("/api/tts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, language_code: languageCode, pace }),
    signal,
  });
}

export type AssistantAction = "SUMMARIZE" | "EXTRACT_DETAIL" | "ANSWER_FROM_TRANSCRIPT";
export type AssistantLine = { id: string; speaker: string; text: string; ts: string };
export type AssistantResponse = {
  status: ProviderStatus;
  answer: string;
  source_ids: string[];
  extracted_value?: string | null;
  uncertain: boolean;
  message?: string | null;
};

export function postAssistant(
  action: AssistantAction,
  transcript: AssistantLine[],
  question?: string,
  signal?: AbortSignal,
): Promise<AssistantResponse> {
  return request<AssistantResponse>("/api/assistant", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, transcript, ...(question ? { question } : {}) }),
    signal,
  });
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
