import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { HandLandmarker } from "@mediapipe/tasks-vision";
import { frameFeatures } from "../agents/signRecognition";
import { HandLoop, drawHands, loadHandLandmarker } from "./handTracker";

export type CaptureResult = { frames: (number[] | null)[]; durationMs: number };
export type TrackerState = "loading" | "ready" | "error";

/**
 * Hand tracking on a <video>. `continuous` keeps the loop running (Teach Mode preview);
 * otherwise it runs only while capturing (saves CPU in a call).
 */
export function useHandCapture(
  videoRef: RefObject<HTMLVideoElement | null>,
  canvasRef: RefObject<HTMLCanvasElement | null> | null,
  continuous: boolean,
) {
  const [state, setState] = useState<TrackerState>("loading");
  const [handsVisible, setHandsVisible] = useState(0);
  const landmarker = useRef<HandLandmarker | null>(null);
  const loop = useRef<HandLoop | null>(null);
  const capturing = useRef(false);
  const buffer = useRef<(number[] | null)[]>([]);
  const startedAt = useRef(0);
  const lastHands = useRef(-1);

  const ensureLoop = useCallback((): HandLoop | null => {
    const video = videoRef.current;
    if (!video || !landmarker.current) return null;
    if (!loop.current) {
      loop.current = new HandLoop(video, landmarker.current, (frame, raw) => {
        if (capturing.current) buffer.current.push(frameFeatures(frame));
        const n = frame.hands.length;
        if (n !== lastHands.current) {
          lastHands.current = n;
          setHandsVisible(n);
        }
        const canvas = canvasRef?.current;
        if (canvas) drawHands(canvas, raw, video.videoWidth, video.videoHeight);
      });
    }
    return loop.current;
  }, [videoRef, canvasRef]);

  useEffect(() => {
    let cancelled = false;
    loadHandLandmarker()
      .then((l) => {
        if (cancelled) return;
        landmarker.current = l;
        setState("ready");
        if (continuous) ensureLoop()?.start();
      })
      .catch(() => !cancelled && setState("error"));
    return () => {
      cancelled = true;
      loop.current?.stop();
      loop.current = null;
    };
  }, [continuous, ensureLoop]);

  const begin = useCallback((): boolean => {
    const l = ensureLoop();
    if (!l) return false;
    buffer.current = [];
    capturing.current = true;
    startedAt.current = performance.now();
    l.start();
    return true;
  }, [ensureLoop]);

  const end = useCallback((): CaptureResult => {
    capturing.current = false;
    if (!continuous) {
      loop.current?.stop();
      const canvas = canvasRef?.current;
      canvas?.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    }
    const frames = buffer.current;
    buffer.current = [];
    return { frames, durationMs: performance.now() - startedAt.current };
  }, [continuous, canvasRef]);

  return { state, handsVisible, begin, end };
}
