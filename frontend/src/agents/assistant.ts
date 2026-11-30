/** Assistant Agent: summarise / answer from the transcript via the backend (LLM + quality gate). */
import { ApiError, postAssistant, type AssistantAction, type AssistantLine } from "../lib/api";
import type { AgentResult } from "../types";

export type AssistantAnswer = {
  action: AssistantAction;
  question?: string;
  /** English answer from the model (already through the server's quality gate). */
  answer: string;
  /** Cited transcript entry ids, in cited order. Only ids that exist in the transcript. */
  source_ids: string[];
  extracted_value: string | null;
  uncertain: boolean;
};

export const MAX_ASSISTANT_LINES = 200;

export async function askAssistant(
  correlationId: string,
  action: AssistantAction,
  lines: AssistantLine[],
  question?: string,
): Promise<AgentResult<AssistantAnswer>> {
  const base = { correlation_id: correlationId, agent: "assistant" as const };
  if (lines.length === 0) {
    return { ...base, status: "failed", error_message: "There is nothing in the transcript yet." };
  }
  try {
    const res = await postAssistant(action, lines.slice(-MAX_ASSISTANT_LINES), question);
    if (res.status !== "success") {
      return { ...base, status: res.status, error_message: res.message ?? "The assistant could not answer." };
    }
    const known = new Set(lines.map((l) => l.id));
    const sources = res.source_ids.filter((id) => known.has(id));
    return {
      ...base,
      status: res.uncertain || sources.length === 0 ? "low_confidence" : "success",
      result: {
        action,
        question,
        answer: res.answer,
        source_ids: sources,
        extracted_value: res.extracted_value ?? null,
        uncertain: res.uncertain || sources.length === 0,
      },
    };
  } catch (e) {
    return {
      ...base,
      status: "failed",
      error_message: e instanceof ApiError ? e.message : "The assistant could not answer.",
    };
  }
}
