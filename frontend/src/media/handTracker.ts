/**
 * MediaPipe HandLandmarker (VIDEO mode, 2 hands), served locally from /mediapipe/wasm and /models.
 * Video frames never leave the browser.
 *
 * Handedness: we feed the RAW (unmirrored) video and use MediaPipe's label as-is everywhere,
 * in Teach Mode and in the call, so the convention is consistent. Only the on-screen preview is mirrored.
 */
import { FilesetResolver, HandLandmarker, type HandLandmarkerResult } from "@mediapipe/tasks-vision";
import type { HandFrame } from "../agents/signRecognition";

const WASM_PATH = "/mediapipe/wasm";
const MODEL_PATH = "/models/hand_landmarker.task";

let loading: Promise<HandLandmarker> | null = null;

async function create(delegate: "GPU" | "CPU"): Promise<HandLandmarker> {
  const fileset = await FilesetResolver.forVisionTasks(WASM_PATH);
  return HandLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: MODEL_PATH, delegate },
    runningMode: "VIDEO",
    numHands: 2,
    minHandDetectionConfidence: 0.5,
    minHandPresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
}

/** Loads once per page; GPU first, CPU fallback. */
export function loadHandLandmarker(): Promise<HandLandmarker> {
  if (!loading) {
    loading = create("GPU").catch(() => create("CPU"));
    loading.catch(() => {
      loading = null; // allow retry
    });
  }
  return loading;
}

export function toHandFrame(result: HandLandmarkerResult, width: number, height: number): HandFrame {
  const aspect = width / height;
  return {
    aspect,
    hands: result.landmarks.map((lms, i) => ({
      label: result.handedness[i]?.[0]?.categoryName === "Left" ? "Left" : "Right",
      landmarks: lms.map((p) => ({ x: p.x * aspect, y: p.y, z: p.z })),
    })),
  };
}

type VideoWithRvfc = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: () => void) => number;
  cancelVideoFrameCallback?: (id: number) => void;
};

/** Runs hand detection on every new video frame until stopped. */
export class HandLoop {
  private running = false;
  private handle: number | null = null;
  private lastTs = -1;
  private readonly video: VideoWithRvfc;
  private readonly landmarker: HandLandmarker;
  private readonly onFrame: (frame: HandFrame, raw: HandLandmarkerResult) => void;

  constructor(
    video: HTMLVideoElement,
    landmarker: HandLandmarker,
    onFrame: (frame: HandFrame, raw: HandLandmarkerResult) => void,
  ) {
    this.video = video as VideoWithRvfc;
    this.landmarker = landmarker;
    this.onFrame = onFrame;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.schedule();
  }

  stop(): void {
    this.running = false;
    if (this.handle !== null) {
      if (this.video.cancelVideoFrameCallback) this.video.cancelVideoFrameCallback(this.handle);
      else cancelAnimationFrame(this.handle);
    }
    this.handle = null;
  }

  private schedule(): void {
    if (!this.running) return;
    const tick = () => this.tick();
    this.handle = this.video.requestVideoFrameCallback
      ? this.video.requestVideoFrameCallback(tick)
      : requestAnimationFrame(tick);
  }

  private tick(): void {
    if (!this.running) return;
    const v = this.video;
    if (v.readyState >= 2 && v.videoWidth > 0) {
      const ts = Math.max(performance.now(), this.lastTs + 1); // must strictly increase
      this.lastTs = ts;
      try {
        const res = this.landmarker.detectForVideo(v, ts);
        this.onFrame(toHandFrame(res, v.videoWidth, v.videoHeight), res);
      } catch {
        /* skip a bad frame */
      }
    }
    this.schedule();
  }
}

/** Draws landmarks and connections. Canvas should be CSS-mirrored the same way as the preview. */
export function drawHands(canvas: HTMLCanvasElement, result: HandLandmarkerResult | null, w: number, h: number): void {
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, w, h);
  if (!result) return;
  result.landmarks.forEach((lms, i) => {
    const left = result.handedness[i]?.[0]?.categoryName === "Left";
    ctx.strokeStyle = left ? "#22d3ee" : "#facc15";
    ctx.fillStyle = left ? "#0e7490" : "#a16207";
    ctx.lineWidth = Math.max(2, w / 240);
    for (const c of HandLandmarker.HAND_CONNECTIONS) {
      const a = lms[c.start];
      const b = lms[c.end];
      ctx.beginPath();
      ctx.moveTo(a.x * w, a.y * h);
      ctx.lineTo(b.x * w, b.y * h);
      ctx.stroke();
    }
    for (const p of lms) {
      ctx.beginPath();
      ctx.arc(p.x * w, p.y * h, Math.max(3, w / 160), 0, Math.PI * 2);
      ctx.fill();
    }
  });
}
