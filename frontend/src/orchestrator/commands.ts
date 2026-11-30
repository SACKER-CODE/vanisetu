/**
 * Voice command routing (orchestrator side).
 * record -> Speech Recognition Agent (user's input language) -> Translation Agent to en-IN if needed
 * -> Voice Command Agent (rule match on both texts) -> orchestrator checks the intent is valid
 * on this screen -> page handler executes -> spoken + visual confirmation.
 */
import { recognizeSpeech } from "../agents/speechRecognition";
import { translateText } from "../agents/translation";
import { matchBoth, type CommandMatch, type Intent } from "../agents/voiceCommand";
import type { AgentResult } from "../types";

export type CommandPage = "home" | "call";

export type InterpretedCommand = CommandMatch & { heard: string; english: string };

const PAGE_INTENTS: Record<CommandPage, ReadonlySet<Intent>> = {
  home: new Set<Intent>(["CREATE_CALL", "JOIN_CALL", "CHANGE_LANGUAGE", "CONFIRM", "CANCEL", "UNKNOWN"]),
  call: new Set<Intent>([
    "MUTE_MIC",
    "UNMUTE_MIC",
    "TOGGLE_CAMERA",
    "TOGGLE_CAPTIONS",
    "CHANGE_LANGUAGE",
    "REPEAT_MESSAGE",
    "REPEAT_SLOW",
    "SUMMARIZE",
    "EXTRACT_DETAIL",
    "END_CALL",
    "CONFIRM",
    "CANCEL",
    "UNKNOWN",
  ]),
};

export function intentAllowed(page: CommandPage, intent: Intent): boolean {
  return PAGE_INTENTS[page].has(intent);
}

/** Reply when a valid command is used on the wrong screen. */
export function wrongPageReply(page: CommandPage, intent: Intent): string {
  if (page === "call" && (intent === "CREATE_CALL" || intent === "JOIN_CALL")) {
    return "You are already in a call. End this call first to start or join another.";
  }
  return "That command works during a call.";
}

export async function interpretCommandClip(
  audio: Blob,
  inputLanguage: string,
): Promise<AgentResult<InterpretedCommand>> {
  const id = crypto.randomUUID();
  const base = { correlation_id: id, agent: "voice_command" as const, model_version: "rules-v1" };
  const stt = await recognizeSpeech(id, audio, inputLanguage);
  if (stt.status !== "success" || !stt.result) {
    return { ...base, status: stt.status, error_message: stt.error_message ?? "I didn't catch that." };
  }
  const heard = stt.result.text;
  const lang = stt.result.language_code ?? inputLanguage;
  let english = heard;
  if (!lang.startsWith("en")) {
    const tr = await translateText(id, heard, lang, "en-IN");
    if (tr.status === "success" && tr.result) english = tr.result.translated_text;
    // On failure, still try the raw text: commands spoken in English, or digits, can match.
  }
  const match = matchBoth(heard, english);
  return { ...base, status: "success", result: { ...match, heard, english } };
}
