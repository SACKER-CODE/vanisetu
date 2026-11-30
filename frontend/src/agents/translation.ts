/** Translation Agent: text -> receiver's language via the backend. Never substitutes a language. */
import { ApiError, postTranslate } from "../lib/api";
import type { AgentResult } from "../types";

export type TranslationResult = { translated_text: string; target_language_code: string };

export async function translateText(
  correlationId: string,
  text: string,
  source: string,
  target: string,
): Promise<AgentResult<TranslationResult>> {
  const base = { correlation_id: correlationId, agent: "translation" as const, model_version: "sarvam-translate" };
  if (source === target) {
    return { ...base, status: "success", result: { translated_text: text, target_language_code: target } };
  }
  try {
    const res = await postTranslate(text, source, target);
    if (res.status === "success" && res.translated_text) {
      return { ...base, status: "success", result: { translated_text: res.translated_text, target_language_code: target } };
    }
    return { ...base, status: res.status, error_message: res.message ?? "Translation unavailable, showing original." };
  } catch (e) {
    return {
      ...base,
      status: "failed",
      error_message: e instanceof ApiError ? "Translation unavailable, showing original." : "Translation failed.",
    };
  }
}
