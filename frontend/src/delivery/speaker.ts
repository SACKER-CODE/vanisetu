/**
 * Speaker: spoken + visual confirmations in the user's own output language.
 * App text is written in English; it is translated with the same real translation service
 * as messages. If translation fails, the English text is shown and read in an English voice
 * (never English text in another language's voice).
 */
import { translateText } from "../agents/translation";
import type { Preferences } from "../types";
import { clampPace } from "../orchestrator/orchestrator";
import type { TtsQueue } from "./ttsQueue";

export type Spoken = { text: string; language: string; english: string };

export class Speaker {
  private readonly cache = new Map<string, string>();

  constructor(
    private readonly tts: TtsQueue,
    private readonly getPrefs: () => Preferences,
  ) {}

  /** English text -> the user's output language (cached). Falls back to English. */
  async localise(english: string): Promise<Spoken> {
    const target = this.getPrefs().output_language;
    if (target === "en-IN") return { text: english, language: "en-IN", english };
    const key = `${target}|${english}`;
    const hit = this.cache.get(key);
    if (hit) return { text: hit, language: target, english };
    const tr = await translateText(crypto.randomUUID(), english, "en-IN", target);
    if (tr.status === "success" && tr.result) {
      this.cache.set(key, tr.result.translated_text);
      if (this.cache.size > 50) this.cache.delete(this.cache.keys().next().value as string);
      return { text: tr.result.translated_text, language: target, english };
    }
    return { text: english, language: "en-IN", english };
  }

  /**
   * Localise and, if the user's output includes audio (or `force`), read it aloud.
   * Returns what to show on screen, so every spoken confirmation has a visual equivalent.
   */
  async say(english: string, opts: { force?: boolean; signal?: AbortSignal } = {}): Promise<Spoken> {
    const spoken = await this.localise(english);
    const prefs = this.getPrefs();
    if (opts.signal?.aborted) return spoken;
    if (opts.force || prefs.output_mode !== "captions") {
      this.tts.enqueue({
        key: `say|${spoken.text}`,
        text: spoken.text,
        language_code: spoken.language,
        pace: clampPace(prefs.speech_rate),
      });
    }
    return spoken;
  }
}
