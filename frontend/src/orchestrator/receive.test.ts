import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TtsQueue, TtsRequest } from "../delivery/ttsQueue";
import { DEFAULT_PREFERENCES } from "../state/preferences";
import type { Preferences, TranscriptEntry } from "../types";
import { Orchestrator, createOutgoingMessage, encodeMessage } from "./orchestrator";

const postTranslate = vi.fn();
vi.mock("../lib/api", async (orig) => ({
  ...(await orig<typeof import("../lib/api")>()),
  postTranslate: (...a: unknown[]) => postTranslate(...a),
}));

function setup(prefs: Partial<Preferences>) {
  const entries = new Map<string, TranscriptEntry>();
  const enqueued: TtsRequest[] = [];
  const announced: string[] = [];
  const tts = { enqueue: (r: TtsRequest) => enqueued.push(r), stop: vi.fn() } as unknown as TtsQueue;
  const orch = new Orchestrator({
    getPrefs: () => ({ ...DEFAULT_PREFERENCES, display_name: "B", ...prefs }),
    publish: async () => {},
    append: (e) => (entries.has(e.id) ? false : (entries.set(e.id, e), true)),
    patch: (id, p) => entries.set(id, { ...entries.get(id)!, ...p }),
    announce: (t) => announced.push(t),
    setStatus: () => {},
    tts,
  });
  return { orch, entries, enqueued, announced };
}

const incoming = (text: string, lang: string) =>
  encodeMessage(createOutgoingMessage({ sender_name: "A", source: "speech", text, source_language_code: lang }));

beforeEach(() => postTranslate.mockReset());

describe("receiver pipeline", () => {
  it("translates into the receiver's language and reads it aloud in that language", async () => {
    postTranslate.mockResolvedValue({ status: "success", translated_text: "TELUGU TEXT" });
    const { orch, entries, enqueued } = setup({ output_language: "te-IN", output_mode: "both" });
    await orch.receive(incoming("namaste", "hi-IN"));
    const e = [...entries.values()][0];
    expect(postTranslate).toHaveBeenCalledWith("namaste", "hi-IN", "te-IN");
    expect(e.translated_text).toBe("TELUGU TEXT");
    expect(e.original_text).toBe("namaste");
    expect(enqueued).toEqual([expect.objectContaining({ text: "TELUGU TEXT", language_code: "te-IN", pace: 1 })]);
  });

  it("skips translation when languages match", async () => {
    const { orch, entries } = setup({ output_language: "hi-IN" });
    await orch.receive(incoming("namaste", "hi-IN"));
    expect(postTranslate).not.toHaveBeenCalled();
    expect([...entries.values()][0].translation_status).toBe("not_needed");
  });

  it("captions-only receivers get no audio", async () => {
    postTranslate.mockResolvedValue({ status: "success", translated_text: "X" });
    const { orch, enqueued } = setup({ output_language: "te-IN", output_mode: "captions" });
    await orch.receive(incoming("hello", "en-IN"));
    expect(enqueued).toHaveLength(0);
  });

  it("on translation failure shows the original and reads it in its OWN language, never a substitute", async () => {
    postTranslate.mockResolvedValue({ status: "failed", message: "down" });
    const { orch, entries, enqueued, announced } = setup({ output_language: "te-IN", output_mode: "audio" });
    await orch.receive(incoming("namaste", "hi-IN"));
    const e = [...entries.values()][0];
    expect(e.translated_text).toBeUndefined();
    expect(e.translation_message).toBe("Translation unavailable, showing original.");
    expect(enqueued[0]).toMatchObject({ text: "namaste", language_code: "hi-IN" });
    expect(announced[0]).toContain("Translation unavailable");
  });

  it("does not read aloud text whose language is unknown and untranslated", async () => {
    postTranslate.mockResolvedValue({ status: "failed" });
    const { orch, enqueued } = setup({ output_language: "te-IN", output_mode: "audio" });
    await orch.receive(incoming("???", "unknown"));
    expect(enqueued).toHaveLength(0);
  });

  it("ignores duplicate message ids", async () => {
    const { orch, entries } = setup({ output_language: "en-IN" });
    const payload = incoming("hi", "en-IN");
    await orch.receive(payload);
    await orch.receive(payload);
    expect(entries.size).toBe(1);
  });

  it("repeat slowly replays the last received message at 0.75 pace without re-translating", async () => {
    postTranslate.mockResolvedValue({ status: "success", translated_text: "T" });
    const { orch, enqueued } = setup({ output_language: "te-IN", output_mode: "captions" });
    await orch.receive(incoming("hello", "en-IN"));
    await orch.repeat(true);
    expect(postTranslate).toHaveBeenCalledTimes(1);
    expect(enqueued).toEqual([expect.objectContaining({ text: "T", language_code: "te-IN", pace: 0.75 })]);
  });

  it("repeat re-translates if the receiver changed language mid-call", async () => {
    postTranslate
      .mockResolvedValueOnce({ status: "success", translated_text: "TE" })
      .mockResolvedValueOnce({ status: "success", translated_text: "TA" });
    let lang = "te-IN";
    const s = setup({});
    const orch = new Orchestrator({
      ...(s.orch as unknown as { d: ConstructorParameters<typeof Orchestrator>[0] }).d,
      getPrefs: () => ({ ...DEFAULT_PREFERENCES, output_language: lang, output_mode: "both" }),
    });
    await orch.receive(incoming("hello", "en-IN"));
    lang = "ta-IN";
    await orch.repeat(false);
    expect(s.enqueued.at(-1)).toMatchObject({ text: "TA", language_code: "ta-IN" });
  });
});
