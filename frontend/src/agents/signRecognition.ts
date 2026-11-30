/**
 * Sign Recognition Agent (Teach Mode): hand landmarks -> features -> k-NN over the user's own samples.
 * Runs entirely in the browser. It recognises ONLY phrases this user taught on this device.
 *
 * Per frame (SPEC section 7 + amendments):
 *  - two hand slots ordered by MediaPipe's raw handedness label (Left, Right); missing hand -> zeros + presence 0
 *  - landmarks relative to the wrist, divided by wrist->middle-MCP distance (position/scale invariant)
 *  - z down-weighted to 0.25 (noisy)
 *  - wrist position relative to frame centre (where the sign happens)
 * Per sample: trim leading/trailing no-hand frames, hold-fill gaps, resample to 32 frames, flatten.
 */
import type { AgentResult } from "../types";

export const MODEL_VERSION = "isl-teach-knn-v1";
export const FRAMES = 32;
export const LANDMARKS = 21;
const HAND_DIMS = LANDMARKS * 3 + 1 + 2; // landmarks + presence + wrist position
export const FRAME_DIMS = HAND_DIMS * 2;
export const VECTOR_DIMS = FRAMES * FRAME_DIMS;

const Z_WEIGHT = 0.25;
const POSITION_WEIGHT = 2;
const K = 3;
const MIN_CONFIDENCE = 0.6;
const MAX_NO_HAND_FRACTION = 0.7;
const THRESHOLD_PERCENTILE = 0.95;
const THRESHOLD_SAFETY = 1.2;

export type Point = { x: number; y: number; z: number };
/** x is expressed in units of frame height (x * width/height) so features are aspect-correct. */
export type HandObservation = { label: "Left" | "Right"; landmarks: Point[] };
export type HandFrame = { hands: HandObservation[]; aspect: number };

export type SignSample = { id: string; label: string; vector: number[]; created: string };
export type SignStatus = "recognized" | "low_confidence" | "unsupported" | "failed";
export type SignClassification = {
  status: SignStatus;
  recognized_text: string | null;
  confidence: number;
  nearest_distance: number | null;
  model_version: string;
  message: string;
};

// ---------------------------------------------------------------- features

function handFeatures(hand: HandObservation | undefined, aspect: number): number[] {
  if (!hand || hand.landmarks.length < LANDMARKS) return new Array(HAND_DIMS).fill(0);
  const w = hand.landmarks[0];
  const m = hand.landmarks[9];
  const scale = Math.hypot(m.x - w.x, m.y - w.y) || 1e-6;
  const out: number[] = [];
  for (let i = 0; i < LANDMARKS; i++) {
    const p = hand.landmarks[i];
    out.push((p.x - w.x) / scale, (p.y - w.y) / scale, ((p.z - w.z) / scale) * Z_WEIGHT);
  }
  out.push(1); // presence
  out.push((w.x - aspect / 2) * POSITION_WEIGHT, (w.y - 0.5) * POSITION_WEIGHT);
  return out;
}

/** One feature vector per frame, or null when no hand is visible. */
export function frameFeatures(frame: HandFrame): number[] | null {
  if (frame.hands.length === 0) return null;
  const left = frame.hands.find((h) => h.label === "Left");
  const right = frame.hands.find((h) => h.label === "Right");
  return [...handFeatures(left, frame.aspect), ...handFeatures(right, frame.aspect)];
}

export function noHandFraction(frames: (number[] | null)[]): number {
  if (frames.length === 0) return 1;
  return frames.filter((f) => f === null).length / frames.length;
}

/** Trim leading/trailing empty frames, hold-fill inner gaps, linearly resample to FRAMES, flatten. */
export function toSampleVector(frames: (number[] | null)[]): number[] | null {
  let start = 0;
  let end = frames.length - 1;
  while (start <= end && frames[start] === null) start++;
  while (end >= start && frames[end] === null) end--;
  if (start > end) return null;
  const seq: number[][] = [];
  let last = frames[start]!;
  for (let i = start; i <= end; i++) {
    if (frames[i]) last = frames[i]!;
    seq.push(last);
  }
  const out = new Array<number>(VECTOR_DIMS);
  for (let f = 0; f < FRAMES; f++) {
    const pos = seq.length === 1 ? 0 : (f * (seq.length - 1)) / (FRAMES - 1);
    const i0 = Math.floor(pos);
    const i1 = Math.min(seq.length - 1, i0 + 1);
    const t = pos - i0;
    for (let d = 0; d < FRAME_DIMS; d++) {
      out[f * FRAME_DIMS + d] = seq[i0][d] * (1 - t) + seq[i1][d] * t;
    }
  }
  return out.map((v) => Math.round(v * 1e4) / 1e4);
}

// ---------------------------------------------------------------- k-NN

/** Euclidean distance, normalised per frame so numbers stay readable. */
export function distance(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    s += d * d;
  }
  return Math.sqrt(s / FRAMES);
}

type Neighbour = { label: string; d: number };

function neighbours(vec: number[], samples: SignSample[], excludeId?: string): Neighbour[] {
  return samples
    .filter((s) => s.id !== excludeId)
    .map((s) => ({ label: s.label, d: distance(vec, s.vector) }))
    .sort((a, b) => a.d - b.d);
}

/** Majority of the k nearest; ties go to the label of the nearest. */
function vote(nbs: Neighbour[]): { label: string; agreement: number; nearest: number } | null {
  const top = nbs.slice(0, Math.min(K, nbs.length));
  if (top.length === 0) return null;
  const counts = new Map<string, number>();
  top.forEach((n) => counts.set(n.label, (counts.get(n.label) ?? 0) + 1));
  let best = top[0].label;
  for (const [label, c] of counts) {
    if (c > (counts.get(best) ?? 0)) best = label;
  }
  const nearest = top.find((n) => n.label === best)!.d;
  return { label: best, agreement: (counts.get(best) ?? 0) / top.length, nearest };
}

/** Confidence factor: 1 well inside the threshold, falling to 0 at the threshold. */
function distanceFactor(d: number, threshold: number): number {
  const knee = 0.7 * threshold;
  if (d <= knee) return 1;
  return Math.max(0, (threshold - d) / (threshold - knee));
}

export function classifyVector(vec: number[], samples: SignSample[], threshold: number): SignClassification {
  const base = { model_version: MODEL_VERSION };
  const v = vote(neighbours(vec, samples));
  if (!v) {
    return { ...base, status: "unsupported", recognized_text: null, confidence: 0, nearest_distance: null,
      message: "No signs have been taught yet." };
  }
  if (v.nearest > threshold) {
    return { ...base, status: "unsupported", recognized_text: null, confidence: 0, nearest_distance: v.nearest,
      message: "I don't recognise that sign." };
  }
  const confidence = Math.round(v.agreement * distanceFactor(v.nearest, threshold) * 100) / 100;
  if (confidence < MIN_CONFIDENCE) {
    return { ...base, status: "low_confidence", recognized_text: v.label, confidence, nearest_distance: v.nearest,
      message: "Not sure. Please sign again." };
  }
  return { ...base, status: "recognized", recognized_text: v.label, confidence, nearest_distance: v.nearest,
    message: `Recognised: ${v.label}` };
}

/** Full capture -> classification, including the "couldn't see your hands" rule on the RAW capture. */
export function classifyCapture(
  frames: (number[] | null)[],
  samples: SignSample[],
  threshold: number | null,
): SignClassification {
  const base = { model_version: MODEL_VERSION, recognized_text: null, confidence: 0, nearest_distance: null };
  if (noHandFraction(frames) > MAX_NO_HAND_FRACTION) {
    return { ...base, status: "failed", message: "I couldn't see your hands. Keep them in view and sign again." };
  }
  const vec = toSampleVector(frames);
  if (!vec) return { ...base, status: "failed", message: "I couldn't see your hands. Keep them in view and sign again." };
  if (threshold === null) {
    return { ...base, status: "unsupported", message: "Teach at least 2 samples of a phrase first." };
  }
  return classifyVector(vec, samples, threshold);
}

// ---------------------------------------------------------------- calibration and evaluation

export type Evaluation = {
  threshold: number | null;
  perPhrase: Record<string, { samples: number; correct: number; accuracy: number | null }>;
  overall: { evaluated: number; correct: number; accuracy: number | null };
};

/**
 * Leave-one-out: classify each sample against all the others (no threshold).
 * Threshold = 95th percentile of nearest same-label distances for correct matches, x1.2 safety.
 * Accuracy is reported only for phrases with >= 3 samples.
 */
export function evaluate(samples: SignSample[]): Evaluation {
  const perPhrase: Evaluation["perPhrase"] = {};
  const correctDistances: number[] = [];
  for (const s of samples) {
    perPhrase[s.label] ??= { samples: 0, correct: 0, accuracy: null };
    perPhrase[s.label].samples++;
  }
  let evaluated = 0;
  let correct = 0;
  for (const s of samples) {
    const nbs = neighbours(s.vector, samples, s.id);
    const v = vote(nbs);
    if (!v) continue;
    const ok = v.label === s.label;
    if (ok) correctDistances.push(v.nearest);
    if (perPhrase[s.label].samples >= 3) {
      evaluated++;
      if (ok) {
        correct++;
        perPhrase[s.label].correct++;
      }
    }
  }
  for (const p of Object.values(perPhrase)) {
    p.accuracy = p.samples >= 3 ? p.correct / p.samples : null;
  }
  let threshold: number | null = null;
  if (correctDistances.length >= 2) {
    const sorted = [...correctDistances].sort((a, b) => a - b);
    const idx = Math.min(sorted.length - 1, Math.ceil(THRESHOLD_PERCENTILE * sorted.length) - 1);
    threshold = Math.round(sorted[idx] * THRESHOLD_SAFETY * 1e4) / 1e4;
  }
  return { threshold, perPhrase, overall: { evaluated, correct, accuracy: evaluated ? correct / evaluated : null } };
}

// ---------------------------------------------------------------- agent wrapper

export type SignResult = { recognized_text: string; nearest_distance: number | null };

/** Maps the classifier's "recognized" to the shared "success" status (SPEC amendment). */
export function toAgentResult(correlationId: string, c: SignClassification): AgentResult<SignResult> {
  const status = c.status === "recognized" ? "success" : c.status;
  return {
    correlation_id: correlationId,
    agent: "sign_recognition",
    status,
    confidence: c.confidence,
    model_version: c.model_version,
    ...(c.status === "recognized" && c.recognized_text
      ? { result: { recognized_text: c.recognized_text, nearest_distance: c.nearest_distance } }
      : {}),
    error_message: c.status === "recognized" ? undefined : c.message,
  };
}
