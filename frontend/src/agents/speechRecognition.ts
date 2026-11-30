/** Speech Recognition Agent: WAV clip -> text via the backend. Never called by other agents. */
import { ApiError, postStt } from "../lib/api";
import type { AgentResult } from "../types";

export type SpeechResult = { text: string; language_code: string | null };

export async function recognizeSpeech(
  correlationId: string,
  audio: Blob,
  languageCode: string,
): Promise<AgentResult<SpeechResult>> {
  const base = { correlation_id: correlationId, agent: "speech_recognition" as const, model_version: "sarvam-saaras:v4" };
  try {
    const res = await postStt(audio, languageCode);
    if (res.status === "success") {
      return { ...base, status: "success", result: { text: res.text, language_code: res.language_code } };
    }
    return { ...base, status: res.status, error_message: res.message ?? "Speech recognition failed." };
  } catch (e) {
    return { ...base, status: "failed", error_message: e instanceof ApiError ? e.message : "Speech recognition failed." };
  }
}
