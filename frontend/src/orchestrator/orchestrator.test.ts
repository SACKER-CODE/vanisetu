import { describe, expect, it } from "vitest";
import { createOutgoingMessage, decodeMessage, encodeMessage } from "./orchestrator";

const enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));

describe("message validation", () => {
  const good = createOutgoingMessage({
    sender_name: "Asha",
    source: "text",
    text: "  Hello there  ",
    source_language_code: "en-IN",
  });

  it("round-trips a valid message and trims text", () => {
    const decoded = decodeMessage(encodeMessage(good));
    expect(decoded).toEqual(good);
    expect(decoded?.original_text).toBe("Hello there");
  });

  it("rejects non-JSON", () => {
    expect(decodeMessage(new TextEncoder().encode("not json"))).toBeNull();
  });

  it.each([
    ["wrong type", { ...good, type: "other" }],
    ["empty text", { ...good, original_text: "" }],
    ["bad source", { ...good, source: "telepathy" }],
    ["bad language", { ...good, source_language_code: "hindi" }],
    ["bad timestamp", { ...good, ts: "yesterday" }],
    ["confidence out of range", { ...good, confidence: 1.5 }],
    ["missing id", { ...good, id: undefined }],
    ["too long", { ...good, original_text: "x".repeat(2001) }],
  ])("rejects %s", (_name, payload) => {
    expect(decodeMessage(enc(payload))).toBeNull();
  });

  it("strips unknown fields", () => {
    const decoded = decodeMessage(enc({ ...good, evil: "<script>" }));
    expect(decoded && "evil" in decoded).toBe(false);
  });
});
