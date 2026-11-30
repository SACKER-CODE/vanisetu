import { describe, expect, it } from "vitest";
import { extractCode, matchBoth, matchCommand, normalizeDigits, spellDigits } from "./voiceCommand";

const cases: [string, string, Record<string, unknown>?][] = [
  // CREATE_CALL
  ["Start a call", "CREATE_CALL"],
  ["create a call please", "CREATE_CALL"],
  ["New call.", "CREATE_CALL"],
  ["Please start a new video call", "CREATE_CALL"],
  // JOIN_CALL
  ["join call 482190", "JOIN_CALL", { code: "482190" }],
  ["Join 4 8 2 1 9 0", "JOIN_CALL", { code: "482190" }],
  ["join call four eight two one nine oh", "JOIN_CALL", { code: "482190" }],
  ["join call 482-190", "JOIN_CALL", { code: "482190" }],
  ["join call double five one two three four", "JOIN_CALL", { code: "551234" }],
  ["join the call", "JOIN_CALL", { code: undefined }],
  // Mic
  ["mute", "MUTE_MIC"],
  ["Mute my microphone", "MUTE_MIC"],
  ["turn off the mic", "MUTE_MIC"],
  ["unmute", "UNMUTE_MIC"],
  ["turn the microphone on", "UNMUTE_MIC"],
  // Camera / captions
  ["camera off", "TOGGLE_CAMERA", { on: false }],
  ["turn on the camera", "TOGGLE_CAMERA", { on: true }],
  ["stop my video", "TOGGLE_CAMERA", { on: false }],
  ["captions on", "TOGGLE_CAPTIONS", { on: true }],
  ["Hide captions", "TOGGLE_CAPTIONS", { on: false }],
  ["captions", "TOGGLE_CAPTIONS", { on: null }],
  // Language
  ["change language to Telugu", "CHANGE_LANGUAGE", { language: "te-IN" }],
  ["Speak in Hindi.", "CHANGE_LANGUAGE", { language: "hi-IN" }],
  ["switch to bangla", "CHANGE_LANGUAGE", { language: "bn-IN" }],
  ["set language English", "CHANGE_LANGUAGE", { language: "en-IN" }],
  // Repeat (slowly first)
  ["repeat slowly", "REPEAT_SLOW"],
  ["Slower please", "REPEAT_SLOW"],
  ["say that again more slowly", "REPEAT_SLOW"],
  ["repeat", "REPEAT_MESSAGE"],
  ["Say that again", "REPEAT_MESSAGE"],
  ["what did she say?", "REPEAT_MESSAGE"],
  // Assistant
  ["summarise", "SUMMARIZE"],
  ["Give me a summary", "SUMMARIZE"],
  ["summarize the call", "SUMMARIZE"],
  ["What was the address?", "EXTRACT_DETAIL", { question: "What was the address?" }],
  ["When is the appointment", "EXTRACT_DETAIL"],
  ["how much is the fee", "EXTRACT_DETAIL"],
  // End call
  ["end call", "END_CALL"],
  ["hang up", "END_CALL"],
  ["please end the video call", "END_CALL"],
  ["leave the meeting", "END_CALL"],
  // Confirmation
  ["yes", "CONFIRM"],
  ["Yes please.", "CONFIRM"],
  ["okay", "CONFIRM"],
  ["no", "CANCEL"],
  ["cancel", "CANCEL"],
  // Unknown
  ["", "UNKNOWN"],
  ["I had rice for lunch", "UNKNOWN"],
  ["Telugu", "UNKNOWN"],
];

describe("matchCommand", () => {
  it.each(cases)("%j -> %s", (text, intent, extra) => {
    const m = matchCommand(text);
    expect(m.intent).toBe(intent);
    if (extra) for (const [k, v] of Object.entries(extra)) expect(m[k as keyof typeof m]).toBe(v);
  });

  it("has at least 25 phrase cases", () => {
    expect(cases.length).toBeGreaterThanOrEqual(25);
  });

  it("never treats 'unmute' as mute", () => {
    expect(matchCommand("please unmute me").intent).toBe("UNMUTE_MIC");
  });
});

describe("normalizeDigits / extractCode", () => {
  it("converts Indic numerals", () => {
    expect(normalizeDigits("४८२१९०")).toBe("482190"); // Devanagari
    expect(normalizeDigits("౪౮౨౧౯౦")).toBe("482190"); // Telugu
    expect(normalizeDigits("৪৮২১৯০")).toBe("482190"); // Bengali
    expect(normalizeDigits("௪௮௨௧௯௦")).toBe("482190"); // Tamil
    expect(normalizeDigits("೪೮೨೧೯೦")).toBe("482190"); // Kannada
  });

  it("does not convert number words inside other words", () => {
    expect(normalizeDigits("someone gone")).toBe("someone gone");
  });

  it("extracts a code with separators, rejects wrong lengths", () => {
    expect(extractCode("call 4,82,190 now")).toBe("482190");
    expect(extractCode("call 12345")).toBeUndefined();
    expect(extractCode("1234567")).toBeUndefined();
  });
});

describe("matchBoth", () => {
  it("takes digits from the raw text when the translation lost them", () => {
    const m = matchBoth("కాల్ ౪౮౨౧౯౦ లో చేరండి", "Join the call");
    expect(m).toEqual({ intent: "JOIN_CALL", code: "482190" });
  });

  it("falls back to the raw text when the translation matched nothing", () => {
    expect(matchBoth("repeat slowly", "Repeat it slowly please?").intent).toBe("REPEAT_SLOW");
    expect(matchBoth("mute", "something odd").intent).toBe("MUTE_MIC");
  });
});

describe("spellDigits", () => {
  it("spaces digits for read-aloud", () => {
    expect(spellDigits("482190")).toBe("4 8 2 1 9 0");
  });
});
