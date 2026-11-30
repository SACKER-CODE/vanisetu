/**
 * Voice Command Agent (rule-based). Matches English command text to an intent.
 * Only used for the separate "Hold for assistant" button, never for normal conversation.
 */

export type Intent =
  | "CREATE_CALL"
  | "JOIN_CALL"
  | "MUTE_MIC"
  | "UNMUTE_MIC"
  | "TOGGLE_CAMERA"
  | "TOGGLE_CAPTIONS"
  | "CHANGE_LANGUAGE"
  | "REPEAT_MESSAGE"
  | "REPEAT_SLOW"
  | "SUMMARIZE"
  | "EXTRACT_DETAIL"
  | "END_CALL"
  | "CONFIRM"
  | "CANCEL"
  | "UNKNOWN";

export type CommandMatch = {
  intent: Intent;
  /** JOIN_CALL: the 6 digits, if heard. */
  code?: string;
  /** CHANGE_LANGUAGE: BCP-47 code. */
  language?: string;
  /** TOGGLE_CAMERA / TOGGLE_CAPTIONS: explicit on/off, or null to toggle. */
  on?: boolean | null;
  /** EXTRACT_DETAIL: the question to ask the assistant. */
  question?: string;
};

// ---------- Digit normalisation ----------

/** Zero code points of Indic digit blocks: Devanagari, Bengali, Tamil, Telugu, Kannada. */
const DIGIT_ZEROS = [0x0966, 0x09e6, 0x0be6, 0x0c66, 0x0ce6];

const WORD_DIGITS: Record<string, string> = {
  zero: "0",
  oh: "0",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
};

/** Indic numerals -> ASCII; English number words ("four", "oh", "double five") -> digits. */
export function normalizeDigits(text: string): string {
  let out = "";
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    const zero = DIGIT_ZEROS.find((z) => cp >= z && cp <= z + 9);
    out += zero !== undefined ? String(cp - zero) : ch;
  }
  const words = "(zero|oh|one|two|three|four|five|six|seven|eight|nine)";
  out = out.replace(new RegExp(`\\b(double|triple)[\\s-]+${words}\\b`, "gi"), (_, n: string, w: string) =>
    WORD_DIGITS[w.toLowerCase()].repeat(n.toLowerCase() === "double" ? 2 : 3),
  );
  out = out.replace(new RegExp(`\\b${words}\\b`, "gi"), (w: string) => WORD_DIGITS[w.toLowerCase()]);
  return out;
}

/** Find a 6-digit call code: a run of digits separated only by spaces, commas, dots or dashes. */
export function extractCode(text: string): string | undefined {
  const norm = normalizeDigits(text);
  const runs = norm.match(/\d(?:[\s,.\-]*\d)*/g) ?? [];
  for (const run of runs) {
    const digits = run.replace(/\D/g, "");
    if (digits.length === 6) return digits;
  }
  const all = norm.replace(/\D/g, "");
  return all.length === 6 ? all : undefined;
}

// ---------- Languages ----------

const LANGUAGE_WORDS: [RegExp, string][] = [
  [/\benglish\b/, "en-IN"],
  [/\bhindi\b/, "hi-IN"],
  [/\btelugu\b/, "te-IN"],
  [/\btamil\b/, "ta-IN"],
  [/\bkannada\b/, "kn-IN"],
  [/\b(bengali|bangla)\b/, "bn-IN"],
  [/\bmarathi\b/, "mr-IN"],
];

function findLanguage(t: string): string | undefined {
  return LANGUAGE_WORDS.find(([re]) => re.test(t))?.[1];
}

function onOff(t: string): boolean | null {
  if (/\b(off|stop|disable|hide|close)\b/.test(t)) return false;
  if (/\b(on|start|enable|show|open)\b/.test(t)) return true;
  return null;
}

/** Lowercase, drop punctuation (keep digits and apostrophes), collapse spaces. */
export function cleanCommandText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[^a-z0-9'\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const POLITE = "(?: please| now| it| that)*";

/** Match one English utterance. Order matters: "repeat slowly" before "repeat", "unmute" before "mute". */
export function matchCommand(text: string): CommandMatch {
  const t = cleanCommandText(text);
  if (!t) return { intent: "UNKNOWN" };

  if (new RegExp(`^(?:yes|yeah|yep|yes please|confirm|ok|okay|sure|go ahead|do it)${POLITE}$`).test(t)) {
    return { intent: "CONFIRM" };
  }
  if (new RegExp(`^(?:no|nope|cancel|don't|do not|never mind|nevermind|no thanks)${POLITE}$`).test(t)) {
    return { intent: "CANCEL" };
  }

  const slow = /\b(slow|slowly|slower)\b/.test(t);
  const repeat = /\b(repeat|again|once more|come again)\b/.test(t) || /\bwhat did (he|she|they) say\b/.test(t);
  if (slow && (repeat || /^(?:say it |speak |talk )?(?:more )?(slow|slowly|slower)\b/.test(t))) {
    return { intent: "REPEAT_SLOW" };
  }
  if (repeat) return { intent: "REPEAT_MESSAGE" };

  if (/\b(summar(y|ise|ize|ies)|recap|sum up|sum it up)\b/.test(t)) return { intent: "SUMMARIZE" };

  if (/\bhang up\b/.test(t) || /\b(end|finish|leave|disconnect|stop|cut|close|exit)\b.*\b(call|meeting)\b/.test(t)) {
    return { intent: "END_CALL" };
  }
  if (/\b(start|create|new|make|begin|open|set up|setup)\b.*\b(call|meeting|room)\b/.test(t)) {
    return { intent: "CREATE_CALL" };
  }
  if (/\bjoin\b/.test(t)) {
    const code = extractCode(t);
    return code ? { intent: "JOIN_CALL", code } : { intent: "JOIN_CALL" };
  }

  const mic = /\b(mic|microphone)\b/.test(t);
  if (/\bunmute\b/.test(t) || (mic && /\b(on|unmute|enable|start)\b/.test(t))) return { intent: "UNMUTE_MIC" };
  if (/\bmute\b/.test(t) || (mic && /\b(off|disable|stop)\b/.test(t))) return { intent: "MUTE_MIC" };

  if (/\b(camera|video)\b/.test(t)) return { intent: "TOGGLE_CAMERA", on: onOff(t) };
  if (/\b(captions?|subtitles?)\b/.test(t)) return { intent: "TOGGLE_CAPTIONS", on: onOff(t) };

  const language = findLanguage(t);
  if (language && /\b(language|speak|talk|switch|change|set|use|in|to)\b/.test(t)) {
    return { intent: "CHANGE_LANGUAGE", language };
  }

  if (/^(what|when|where|who|whose|which|how much|how many|how long|what's|whats|at what)\b/.test(t) ||
      /\b(what was|what is|when is|when was|where is|how much|how many|what time)\b/.test(t)) {
    return { intent: "EXTRACT_DETAIL", question: text.trim() };
  }
  return { intent: "UNKNOWN" };
}

/**
 * Match using the translated English text first, then the raw STT text (it may already be
 * English, and its numerals may survive better). Digits are taken from either.
 */
export function matchBoth(raw: string, english: string): CommandMatch {
  const m = matchCommand(english);
  if (m.intent === "JOIN_CALL" && !m.code) {
    const code = extractCode(raw);
    return code ? { ...m, code } : m;
  }
  if (m.intent !== "UNKNOWN" || raw === english) return m;
  return matchCommand(raw);
}

export const UNKNOWN_REPLY: Record<"home" | "call", string> = {
  home: "Sorry, I didn't catch a command. You can say: start a call, join call and the six digits, or change language to Telugu.",
  call: "Sorry, I didn't catch a command. You can say: repeat, summarise, mute, end call.",
};

/** "482190" -> "4 8 2 1 9 0" so read-aloud says each digit. */
export function spellDigits(code: string): string {
  return code.split("").join(" ");
}
