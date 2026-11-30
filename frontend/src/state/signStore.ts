/**
 * Taught ISL samples, stored ONLY in this browser's localStorage (never uploaded).
 * Only resampled 32-frame vectors (4 decimals) are stored, never raw frames.
 */
import { MODEL_VERSION, VECTOR_DIMS, evaluate, type SignSample } from "../agents/signRecognition";

export const SIGN_STORAGE_KEY = "vaanisetu.isl.samples.v1";

export const DEFAULT_PHRASES = ["Hello", "Thank you", "I need help", "Yes", "No", "Please wait"];

export type SignStoreData = {
  version: 1;
  model_version: string;
  dims: number;
  phrases: string[];
  samples: SignSample[];
  threshold: number | null;
};

export function emptyStore(): SignStoreData {
  return { version: 1, model_version: MODEL_VERSION, dims: VECTOR_DIMS, phrases: [...DEFAULT_PHRASES], samples: [], threshold: null };
}

/** Validates shape; throws a human-readable error for bad imports. */
export function parseStore(raw: unknown): SignStoreData {
  if (typeof raw !== "object" || raw === null) throw new Error("This file is not a VaaniSetu signs export.");
  const d = raw as Partial<SignStoreData>;
  if (d.version !== 1 || !Array.isArray(d.samples) || !Array.isArray(d.phrases)) {
    throw new Error("This file is not a VaaniSetu signs export.");
  }
  if (d.dims !== VECTOR_DIMS) throw new Error("These samples were made with a different model version.");
  const samples: SignSample[] = [];
  for (const s of d.samples) {
    if (
      typeof s?.id !== "string" ||
      typeof s.label !== "string" ||
      !Array.isArray(s.vector) ||
      s.vector.length !== VECTOR_DIMS ||
      !s.vector.every((v: unknown) => typeof v === "number" && Number.isFinite(v))
    ) {
      throw new Error("The file contains an invalid sample.");
    }
    samples.push({ id: s.id, label: s.label.slice(0, 60), vector: s.vector, created: String(s.created ?? "") });
  }
  const phrases = Array.from(
    new Set([...d.phrases.filter((p): p is string => typeof p === "string").map((p) => p.slice(0, 60)), ...samples.map((s) => s.label)]),
  );
  return withCalibration({ ...emptyStore(), phrases, samples });
}

/** Recomputes the threshold from leave-one-out distances. */
export function withCalibration(d: SignStoreData): SignStoreData {
  return { ...d, threshold: evaluate(d.samples).threshold };
}

export function loadStore(): SignStoreData {
  try {
    const raw = localStorage.getItem(SIGN_STORAGE_KEY);
    if (!raw) return emptyStore();
    return parseStore(JSON.parse(raw));
  } catch {
    return emptyStore();
  }
}

/** Returns an error message if storage is full/unavailable. */
export function saveStore(d: SignStoreData): string | null {
  try {
    localStorage.setItem(SIGN_STORAGE_KEY, JSON.stringify(d));
    return null;
  } catch {
    return "Could not save: this browser's storage is full. Export your samples, then delete some.";
  }
}

export function storageBytes(d: SignStoreData): number {
  return JSON.stringify(d).length * 2; // localStorage stores UTF-16
}
