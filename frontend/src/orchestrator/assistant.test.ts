import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TtsQueue } from "../delivery/ttsQueue";
import { DEFAULT_PREFERENCES } from "../state/preferences";
import type { AiStatus, TranscriptEntry } from "../types";
import { Orchestrator, englishOf } from "./orchestrator";

const postTranslate = vi.fn();
const postAssistant = vi.fn();
vi.mock("../lib/api", async (orig) => ({
  ...(await orig<typeof import("../lib/api")>()),
  postTranslate: (...a: unknown[]) => postTranslate(...a),
  postAssistant: (...a: unknown[]) => postAssistant(...a),
}));

const line = (id: string, text: string, lang: string, extra: Partial<TranscriptEntry> = {}): TranscriptEntry => ({
  id,
  speaker: id.toUpperCase(),
  is_local: false,
  source: "speech",
  original_text: text,
  source_language_code: lang,
  ts: "2026-11-30T10:00:00Z",
  ...extra,
});

function setup() {
  const patched: Record<string, Partial<TranscriptEntry>> = {};
  const statuses: [AiStatus, string | undefined][] = [];
  const orch = new Orchestrator({
    getPrefs: () => DEFAULT_PREFERENCES,
    publish: async () => {},
    append: () => true,
    patch: (id, p) => (patched[id] = { ...patched[id], ...p }),
    announce: () => {},
    setStatus: (s, d) => statuses.push([s, d]),
    tts: { enqueue: vi.fn(), stop: vi.fn() } as unknown as TtsQueue,
  });
  return { orch, patched, statuses };
}

beforeEach(() => {
  postTranslate.mockReset();
  postAssistant.mockReset();
});

describe("englishOf", () => {
  it("uses English originals and English translations without a network call", () => {
    expect(englishOf(line("a", "hello", "en-IN"))).toBe("hello");
    expect(
      englishOf(line("b", "namaste", "hi-IN", { translation_status: "success", translated_text: "hello", display_language: "en-IN" })),
    ).toBe("hello");
    expect(englishOf(line("c", "namaste", "hi-IN"))).toBeUndefined();
  });
});

describe("Orchestrator.ask", () => {
  it("translates non-English lines to English lazily, stores english_text, and sends English", async () => {
    postTranslate.mockResolvedValue({ status: "success", translated_text: "The fee is 500 rupees" });
    postAssistant.mockResolvedValue({
      status: "success",
      answer: "500 rupees.",
      source_ids: ["b"],
      extracted_value: "500 rupees",
      uncertain: false,
    });
    const { orch, patched, statuses } = setup();
    const res = await orch.ask(
      "EXTRACT_DETAIL",
      [line("a", "How much is it?", "en-IN"), line("b", "ఫీజు 500 రూపాయలు", "te-IN")],
      "How much is the fee?",
    );
    expect(postTranslate).toHaveBeenCalledTimes(1);
    expect(postTranslate).toHaveBeenCalledWith("ఫీజు 500 రూపాయలు", "te-IN", "en-IN");
    expect(patched.b.english_text).toBe("The fee is 500 rupees");
    const [action, lines, question] = postAssistant.mock.calls[0];
    expect(action).toBe("EXTRACT_DETAIL");
    expect(question).toBe("How much is the fee?");
    expect(lines).toEqual([
      expect.objectContaining({ id: "a", text: "How much is it?" }),
      expect.objectContaining({ id: "b", text: "The fee is 500 rupees" }),
    ]);
    expect(res.status).toBe("success");
    expect(res.result?.source_ids).toEqual(["b"]);
    expect(statuses.at(-1)?.[0]).toBe("done");
  });

  it("drops source ids that aren't in the transcript and marks the answer uncertain", async () => {
    postAssistant.mockResolvedValue({ status: "success", answer: "Friday.", source_ids: ["zzz"], uncertain: false });
    const { orch, statuses } = setup();
    const res = await orch.ask("SUMMARIZE", [line("a", "See you Friday", "en-IN")]);
    expect(res.status).toBe("low_confidence");
    expect(res.result?.source_ids).toEqual([]);
    expect(res.result?.uncertain).toBe(true);
    expect(statuses.at(-1)?.[0]).toBe("uncertain");
  });

  it("reports not_configured honestly without inventing an answer", async () => {
    postAssistant.mockResolvedValue({
      status: "not_configured",
      answer: "",
      source_ids: [],
      uncertain: true,
      message: "Summary is not configured in this prototype.",
    });
    const { orch, statuses } = setup();
    const res = await orch.ask("SUMMARIZE", [line("a", "hello", "en-IN")]);
    expect(res.result).toBeUndefined();
    expect(res.error_message).toBe("Summary is not configured in this prototype.");
    expect(statuses.at(-1)).toEqual(["unavailable", "Summary is not configured in this prototype."]);
  });

  it("does not call the server with an empty transcript", async () => {
    const { orch } = setup();
    const res = await orch.ask("SUMMARIZE", []);
    expect(res.status).toBe("failed");
    expect(postAssistant).not.toHaveBeenCalled();
  });
});
