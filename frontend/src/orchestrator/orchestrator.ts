/**
 * The orchestrator is the ONLY router between agents and delivery.
 * Phase 1: message encoding, validation and conversion to transcript entries.
 * Later phases add speech, translation, TTS, sign and command routing here.
 */
import type { ChatMessage, MessageSource, TranscriptEntry } from "../types";

export const DATA_TOPIC = "vaanisetu";
export const MAX_TEXT_LENGTH = 2000;

const SOURCES: readonly MessageSource[] = ["speech", "sign", "text"];
const LANG_PATTERN = /^[a-z]{2,3}-[A-Z]{2}$/;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function createOutgoingMessage(params: {
  sender_name: string;
  source: MessageSource;
  text: string;
  source_language_code: string;
  confidence?: number;
}): ChatMessage {
  return {
    type: "message",
    id: crypto.randomUUID(),
    sender_name: params.sender_name,
    source: params.source,
    original_text: params.text.trim().slice(0, MAX_TEXT_LENGTH),
    source_language_code: params.source_language_code,
    ...(params.confidence !== undefined ? { confidence: params.confidence } : {}),
    ts: new Date().toISOString(),
  };
}

export function encodeMessage(msg: ChatMessage): Uint8Array {
  return encoder.encode(JSON.stringify(msg));
}

/** Validate an incoming payload. Returns null for anything that isn't a well-formed ChatMessage. */
export function decodeMessage(payload: Uint8Array): ChatMessage | null {
  let data: unknown;
  try {
    data = JSON.parse(decoder.decode(payload));
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const m = data as Record<string, unknown>;
  const str = (v: unknown, max: number) => typeof v === "string" && v.length > 0 && v.length <= max;
  if (m.type !== "message") return null;
  if (!str(m.id, 100) || !str(m.sender_name, 80) || !str(m.original_text, MAX_TEXT_LENGTH)) return null;
  if (!SOURCES.includes(m.source as MessageSource)) return null;
  if (typeof m.source_language_code !== "string" || !LANG_PATTERN.test(m.source_language_code)) return null;
  if (typeof m.ts !== "string" || Number.isNaN(Date.parse(m.ts))) return null;
  if (m.confidence !== undefined && (typeof m.confidence !== "number" || m.confidence < 0 || m.confidence > 1)) {
    return null;
  }
  return {
    type: "message",
    id: m.id as string,
    sender_name: m.sender_name as string,
    source: m.source as MessageSource,
    original_text: m.original_text as string,
    source_language_code: m.source_language_code,
    ...(m.confidence !== undefined ? { confidence: m.confidence as number } : {}),
    ts: m.ts,
  };
}

export function toTranscriptEntry(msg: ChatMessage, isLocal: boolean): TranscriptEntry {
  return {
    id: msg.id,
    speaker: msg.sender_name,
    is_local: isLocal,
    source: msg.source,
    original_text: msg.original_text,
    source_language_code: msg.source_language_code,
    confidence: msg.confidence,
    ts: msg.ts,
  };
}
