/**
 * The orchestrator is the ONLY router between agents and delivery.
 * Agents never call each other; they return AgentResult and the orchestrator decides what to deliver.
 */
import { askAssistant, MAX_ASSISTANT_LINES, type AssistantAnswer } from "../agents/assistant";
import { recognizeSpeech } from "../agents/speechRecognition";
import type { AssistantAction, AssistantLine } from "../lib/api";
import { translateText } from "../agents/translation";
import type { TtsQueue } from "../delivery/ttsQueue";
import type { SignResult } from "../agents/signRecognition";
import type { AgentResult, AiStatus, ChatMessage, MessageSource, Preferences, TranscriptEntry } from "../types";

export const DATA_TOPIC = "vaanisetu";
export const MAX_TEXT_LENGTH = 2000;
export const SLOW_FACTOR = 0.75;

const SOURCES: readonly MessageSource[] = ["speech", "sign", "text"];
/** BCP-47 like "te-IN", or "unknown" when the sender's language was not detected. */
const LANG_PATTERN = /^([a-z]{2,3}-[A-Z]{2}|unknown)$/;
const TTS_LANGUAGES = new Set(["en-IN", "hi-IN", "te-IN", "ta-IN", "kn-IN", "bn-IN", "mr-IN"]);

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

/** English text of a line if we already have it (no network). */
export function englishOf(e: TranscriptEntry): string | undefined {
  if (e.english_text) return e.english_text;
  if (e.source_language_code.startsWith("en")) return e.original_text;
  if (e.translation_status === "success" && e.translated_text && e.display_language?.startsWith("en")) {
    return e.translated_text;
  }
  return undefined;
}

export function clampPace(p: number): number {
  return Math.min(2, Math.max(0.5, Math.round(p * 100) / 100));
}

export type OrchestratorDeps = {
  getPrefs: () => Preferences;
  publish: (msg: ChatMessage) => Promise<void>;
  append: (entry: TranscriptEntry) => boolean;
  patch: (id: string, patch: Partial<TranscriptEntry>) => void;
  announce: (text: string, politeness?: "polite" | "assertive") => void;
  setStatus: (status: AiStatus, detail?: string) => void;
  tts: TtsQueue;
};

type DeliverOptions = { isNew: boolean; forceAudio?: boolean; slow?: boolean };

export class Orchestrator {
  private readonly d: OrchestratorDeps;
  /** Local mirror of entries so async steps never read stale React state. */
  private entries = new Map<string, TranscriptEntry>();
  private lastReceivedId: string | null = null;

  constructor(deps: OrchestratorDeps) {
    this.d = deps;
  }

  get hasReceived(): boolean {
    return this.lastReceivedId !== null;
  }

  private update(id: string, patch: Partial<TranscriptEntry>): TranscriptEntry | undefined {
    const e = this.entries.get(id);
    if (!e) return undefined;
    const next = { ...e, ...patch };
    this.entries.set(id, next);
    this.d.patch(id, patch);
    return next;
  }

  // ---------- Outgoing ----------

  private async send(source: MessageSource, text: string, language: string, confidence?: number): Promise<void> {
    const msg = createOutgoingMessage({
      sender_name: this.d.getPrefs().display_name.trim() || "Guest",
      source,
      text,
      source_language_code: language,
      confidence,
    });
    await this.d.publish(msg);
    const entry = toTranscriptEntry(msg, true);
    this.entries.set(entry.id, entry);
    this.d.append(entry);
  }

  async sendText(text: string): Promise<void> {
    await this.send("text", text, this.d.getPrefs().input_language);
  }

  /**
   * Sign Recognition Agent result. Only `success` (recognised) is ever sent; anything else
   * stays with the signer. Taught phrases are English labels, so they are sent as en-IN.
   */
  async sendSign(result: AgentResult<SignResult>): Promise<boolean> {
    if (result.status !== "success" || !result.result) return false;
    await this.send("sign", result.result.recognized_text, "en-IN", result.confidence);
    this.d.setStatus("done", `Sent sign: "${result.result.recognized_text}"`);
    return true;
  }

  /** Push-to-talk clip: Speech Recognition Agent -> send original text + source language. */
  async handleSpeechClip(audio: Blob): Promise<void> {
    const prefs = this.d.getPrefs();
    this.d.setStatus("processing", "Recognising speech...");
    const res = await recognizeSpeech(crypto.randomUUID(), audio, prefs.input_language);
    if (res.status !== "success" || !res.result) {
      const msg = res.error_message ?? "Speech recognition failed.";
      this.d.setStatus(res.status === "not_configured" ? "unavailable" : "uncertain", msg);
      this.d.announce(msg);
      return;
    }
    const lang = res.result.language_code ?? prefs.input_language;
    try {
      await this.send("speech", res.result.text, lang);
      this.d.setStatus("done", `Sent: "${res.result.text}"`);
    } catch {
      const msg = "Recognised, but the message could not be sent. Check your connection.";
      this.d.setStatus("uncertain", msg);
      this.d.announce(msg, "assertive");
    }
  }

  // ---------- Incoming ----------

  /** validate -> append -> translate -> caption -> TTS -> announce */
  async receive(payload: Uint8Array): Promise<void> {
    const msg = decodeMessage(payload);
    if (!msg) return;
    const entry: TranscriptEntry = { ...toTranscriptEntry(msg, false), translation_status: "pending" };
    if (this.entries.has(entry.id)) return;
    this.entries.set(entry.id, entry);
    if (!this.d.append(entry)) return;
    this.lastReceivedId = entry.id;
    await this.deliver(entry.id, { isNew: true });
  }

  /** Repeat the last received message (audio), optionally slowly. */
  async repeat(slow: boolean): Promise<void> {
    if (!this.lastReceivedId) {
      this.d.announce("There is no message to repeat yet.");
      this.d.setStatus("idle", "There is no message to repeat yet.");
      return;
    }
    this.d.tts.stop();
    await this.deliver(this.lastReceivedId, { isNew: false, forceAudio: true, slow });
  }

  // ---------- Assistant ----------

  /**
   * Ask the Assistant Agent about the transcript. Lines are sent in English (filled lazily into
   * `english_text`) so the server's quality gate compares like with like; the UI quotes originals.
   */
  async ask(
    action: AssistantAction,
    transcript: TranscriptEntry[],
    question?: string,
  ): Promise<AgentResult<AssistantAnswer>> {
    this.d.setStatus("processing", action === "SUMMARIZE" ? "Summarising..." : "Looking in the transcript...");
    const lines = await this.englishLines(transcript.slice(-MAX_ASSISTANT_LINES));
    const res = await askAssistant(crypto.randomUUID(), action, lines, question);
    if (res.result) {
      this.d.setStatus(
        res.result.uncertain ? "uncertain" : "done",
        res.result.uncertain ? "Please verify: the assistant isn't sure about this answer." : undefined,
      );
    } else {
      const msg = res.error_message ?? "The assistant could not answer.";
      this.d.setStatus(res.status === "not_configured" ? "unavailable" : "uncertain", msg);
    }
    return res;
  }

  private async englishLines(entries: TranscriptEntry[]): Promise<AssistantLine[]> {
    const english = await Promise.all(
      entries.map(async (e) => {
        const known = englishOf(e);
        if (known) return known;
        const tr = await translateText(e.id, e.original_text, e.source_language_code, "en-IN");
        if (tr.status === "success" && tr.result) {
          if (this.entries.has(e.id)) this.update(e.id, { english_text: tr.result.translated_text });
          else this.d.patch(e.id, { english_text: tr.result.translated_text });
          return tr.result.translated_text;
        }
        return e.original_text; // best effort; the quality gate will mark unsupported answers uncertain
      }),
    );
    return entries.map((e, i) => ({ id: e.id, speaker: e.speaker, text: english[i], ts: e.ts }));
  }

  private async deliver(id: string, opts: DeliverOptions): Promise<void> {
    let entry = this.entries.get(id);
    if (!entry) return;
    const prefs = this.d.getPrefs();
    const target = prefs.output_language;

    // 1. Translate into the receiver's language (reuse if already in that language).
    if (!(entry.display_language === target && entry.translated_text)) {
      if (entry.source_language_code === target) {
        entry = this.update(id, {
          translation_status: "not_needed",
          translated_text: undefined,
          display_language: target,
          translation_message: undefined,
        });
      } else {
        this.d.setStatus("processing", "Translating...");
        const tr = await translateText(id, entry.original_text, entry.source_language_code, target);
        if (tr.status === "success" && tr.result) {
          entry = this.update(id, {
            translation_status: "success",
            translated_text: tr.result.translated_text,
            display_language: target,
            translation_message: undefined,
          });
        } else {
          const status = tr.status === "unsupported" || tr.status === "not_configured" ? tr.status : "failed";
          entry = this.update(id, {
            translation_status: status,
            translated_text: undefined,
            display_language: undefined,
            translation_message: "Translation unavailable, showing original.",
          });
        }
      }
    }
    if (!entry) return;

    const translated = entry.translation_status === "success" && entry.translated_text;
    const shownText = translated ? entry.translated_text! : entry.original_text;
    const failed = entry.translation_status === "failed" || entry.translation_status === "unsupported" ||
      entry.translation_status === "not_configured";

    // 2. Announce for screen readers.
    if (opts.isNew) {
      this.d.announce(`${entry.speaker}: ${shownText}${failed ? ". Translation unavailable, showing original." : ""}`);
    } else {
      this.d.announce(`Repeating${opts.slow ? " slowly" : ""}: ${shownText}`);
    }

    // 3. Audio, if the receiver's output includes audio (or they explicitly asked to repeat).
    const wantsAudio = opts.forceAudio || prefs.output_mode !== "captions";
    if (!wantsAudio) {
      this.d.setStatus(failed ? "uncertain" : "done", failed ? "Translation unavailable, showing original." : undefined);
      return;
    }
    // Speak in the language of the text we actually have. Never read text in the wrong voice.
    const ttsLang = translated || entry.translation_status === "not_needed" ? target : entry.source_language_code;
    if (!TTS_LANGUAGES.has(ttsLang)) {
      const msg = "Can't read this message aloud: its language is unknown.";
      this.d.setStatus("uncertain", msg);
      if (!opts.isNew) this.d.announce(msg);
      return;
    }
    const pace = clampPace(prefs.speech_rate * (opts.slow ? SLOW_FACTOR : 1));
    this.d.tts.enqueue({ key: id, text: shownText, language_code: ttsLang, pace });
    this.d.setStatus(failed ? "uncertain" : "done", failed ? "Translation unavailable, reading the original." : undefined);
  }
}
