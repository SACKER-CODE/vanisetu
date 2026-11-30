import { describe, expect, it } from "vitest";
import {
  FRAMES,
  FRAME_DIMS,
  VECTOR_DIMS,
  classifyCapture,
  evaluate,
  frameFeatures,
  toAgentResult,
  toSampleVector,
  type HandFrame,
  type Point,
  type SignSample,
} from "./signRecognition";

// Deterministic PRNG so tests are stable.
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

/** A synthetic "sign": one hand whose fingers bend over time according to a per-label pattern. */
function makeFrames(pattern: number, noise: number, rand: () => number, n = 30): HandFrame[] {
  const frames: HandFrame[] = [];
  for (let f = 0; f < n; f++) {
    const t = f / Math.max(1, n - 1);
    const landmarks: Point[] = [];
    for (let i = 0; i < 21; i++) {
      const finger = Math.floor(i / 4);
      const bend = Math.sin(t * Math.PI * (1 + pattern) + finger * pattern) * 0.05;
      landmarks.push({
        x: 0.6 + (i % 5) * 0.02 + bend + (rand() - 0.5) * noise,
        y: 0.5 - (i / 21) * 0.15 + bend * pattern + (rand() - 0.5) * noise,
        z: (rand() - 0.5) * noise,
      });
    }
    frames.push({ aspect: 4 / 3, hands: [{ label: "Right", landmarks }] });
  }
  return frames;
}

function sampleOf(label: string, pattern: number, seed: number, id: string): SignSample {
  const rand = rng(seed);
  const vec = toSampleVector(makeFrames(pattern, 0.004, rand).map(frameFeatures))!;
  return { id, label, vector: vec, created: "" };
}

describe("features", () => {
  it("is position invariant: shifting the whole hand changes only the wrist-position dims", () => {
    const rand = rng(1);
    const [f] = makeFrames(1, 0, rand, 1);
    const moved: HandFrame = {
      ...f,
      hands: f.hands.map((h) => ({ ...h, landmarks: h.landmarks.map((p) => ({ ...p, x: p.x + 0.1 })) })),
    };
    const a = frameFeatures(f)!;
    const b = frameFeatures(moved)!;
    const rightStart = FRAME_DIMS / 2;
    for (let i = 0; i < 63; i++) expect(b[rightStart + i]).toBeCloseTo(a[rightStart + i], 6);
  });

  it("missing hand slot is zeros with presence 0", () => {
    const [f] = makeFrames(1, 0, rng(2), 1);
    const v = frameFeatures(f)!;
    expect(v.slice(0, FRAME_DIMS / 2).every((x) => x === 0)).toBe(true);
    expect(v[FRAME_DIMS / 2 + 63]).toBe(1);
  });

  it("trims leading/trailing empty frames and resamples to 32 frames", () => {
    const frames = makeFrames(1, 0, rng(3), 10).map(frameFeatures);
    const padded = [null, null, null, ...frames, null, null];
    expect(toSampleVector(padded)).toEqual(toSampleVector(frames));
    expect(toSampleVector(frames)!.length).toBe(VECTOR_DIMS);
    expect(VECTOR_DIMS).toBe(FRAMES * FRAME_DIMS);
  });
});

describe("classifier", () => {
  const phrases = [
    ["Hello", 1],
    ["Thank you", 2],
    ["Yes", 3],
  ] as const;
  const samples: SignSample[] = phrases.flatMap(([label, p], li) =>
    Array.from({ length: 5 }, (_, i) => sampleOf(label, p, 100 * li + i + 1, `${label}-${i}`)),
  );
  const ev = evaluate(samples);

  it("leave-one-out accuracy is reported per phrase with >= 3 samples", () => {
    expect(ev.overall.evaluated).toBe(15);
    expect(ev.overall.accuracy).toBe(1);
    expect(ev.perPhrase["Hello"]).toMatchObject({ samples: 5, accuracy: 1 });
    expect(ev.threshold).toBeGreaterThan(0);
  });

  it("recognises a new performance of a taught sign", () => {
    const rand = rng(999);
    const frames = makeFrames(2, 0.004, rand).map(frameFeatures);
    const c = classifyCapture(frames, samples, ev.threshold);
    expect(c.status).toBe("recognized");
    expect(c.recognized_text).toBe("Thank you");
    expect(c.confidence).toBeGreaterThanOrEqual(0.6);
  });

  it("rejects an untaught gesture instead of guessing", () => {
    const rand = rng(4242);
    const frames = makeFrames(7.5, 0.004, rand).map(frameFeatures);
    const c = classifyCapture(frames, samples, ev.threshold);
    expect(c.status).toBe("unsupported");
    expect(c.recognized_text).toBeNull();
  });

  it("fails when hands are missing in more than 70% of frames", () => {
    const frames = makeFrames(1, 0.004, rng(5)).map(frameFeatures);
    const mostlyEmpty = frames.map((f, i) => (i % 5 === 0 ? f : null));
    expect(classifyCapture(mostlyEmpty, samples, ev.threshold).status).toBe("failed");
  });

  it("needs a calibrated threshold before recognising anything", () => {
    const frames = makeFrames(1, 0.004, rng(6)).map(frameFeatures);
    expect(classifyCapture(frames, samples.slice(0, 1), null).status).toBe("unsupported");
  });

  it("maps recognized -> success for the orchestrator, and never attaches a result to non-success", () => {
    const ok = toAgentResult("c", {
      status: "recognized", recognized_text: "Yes", confidence: 0.9, nearest_distance: 1, model_version: "m", message: "",
    });
    expect(ok.status).toBe("success");
    expect(ok.result?.recognized_text).toBe("Yes");
    const low = toAgentResult("c", {
      status: "low_confidence", recognized_text: "Yes", confidence: 0.4, nearest_distance: 1, model_version: "m", message: "x",
    });
    expect(low.status).toBe("low_confidence");
    expect(low.result).toBeUndefined();
  });
});
