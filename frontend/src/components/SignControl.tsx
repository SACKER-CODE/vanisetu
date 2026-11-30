import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Hand, Send, X } from "lucide-react";
import { classifyCapture, toAgentResult, type SignClassification } from "../agents/signRecognition";
import { useAnnouncer } from "../delivery/announcer";
import { useHandCapture } from "../media/useHandCapture";
import type { Orchestrator } from "../orchestrator/orchestrator";
import { loadStore } from "../state/signStore";
import Button from "./Button";
import HoldButton from "./HoldButton";

const MIN_MS = 500;
const MAX_MS = 4000;
const AUTO_SEND_MS = 2000;

type Props = {
  cameraTrack: MediaStreamTrack | null;
  orch: Orchestrator;
  canSend: boolean;
  disabledReason?: string;
  autoSend: boolean;
  onHoldingChange: (holding: boolean) => void;
};

/**
 * Hold to sign. MediaPipe runs on a hidden <video> fed from the LiveKit camera track
 * (camera is not opened twice). Positioned offscreen, never display:none (browsers throttle it).
 * The result is shown to the signer first; only a recognised sign can be sent.
 */
export default function SignControl({ cameraTrack, orch, canSend, disabledReason, autoSend, onHoldingChange }: Props) {
  const { announce } = useAnnouncer();
  const videoRef = useRef<HTMLVideoElement>(null);
  const store = useMemo(loadStore, []);
  const { state: tracker, begin, end } = useHandCapture(videoRef, null, false);
  const [holding, setHolding] = useState(false);
  const [pending, setPending] = useState<SignClassification | null>(null);
  const [countdown, setCountdown] = useState(0);
  const holdingRef = useRef(false);
  const autoStop = useRef<number | null>(null);
  const sendTimer = useRef<number | null>(null);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.srcObject = cameraTrack ? new MediaStream([cameraTrack]) : null;
    if (cameraTrack) void v.play().catch(() => {});
  }, [cameraTrack]);

  const clearSendTimer = () => {
    if (sendTimer.current !== null) window.clearInterval(sendTimer.current);
    sendTimer.current = null;
    setCountdown(0);
  };
  useEffect(() => () => clearSendTimer(), []);

  const doSend = async (c: SignClassification) => {
    clearSendTimer();
    setPending(null);
    try {
      await orch.sendSign(toAgentResult(crypto.randomUUID(), c));
      announce(`Sent: ${c.recognized_text}`);
    } catch {
      announce("The sign could not be sent. Check your connection.", "assertive");
    }
  };

  const cancel = () => {
    clearSendTimer();
    setPending(null);
    announce("Cancelled. Nothing was sent.");
  };

  const start = () => {
    if (holdingRef.current || !begin()) return;
    holdingRef.current = true;
    setHolding(true);
    onHoldingChange(true);
    clearSendTimer();
    setPending(null);
    autoStop.current = window.setTimeout(finish, MAX_MS);
  };

  function finish() {
    if (!holdingRef.current) return;
    holdingRef.current = false;
    if (autoStop.current !== null) window.clearTimeout(autoStop.current);
    autoStop.current = null;
    setHolding(false);
    onHoldingChange(false);
    const { frames, durationMs } = end();
    if (durationMs < MIN_MS) {
      announce("Too short. Hold while you sign.");
      setPending({ status: "failed", recognized_text: null, confidence: 0, nearest_distance: null, model_version: "", message: "Too short. Hold while you sign." });
      return;
    }
    const c = classifyCapture(frames, store.samples, store.threshold);
    setPending(c);
    if (c.status !== "recognized") {
      announce(`${c.message} Nothing was sent.`);
      return;
    }
    announce(`Recognised ${c.recognized_text}, confidence ${Math.round(c.confidence * 100)} percent.${autoSend ? " Sending in 2 seconds. Press Cancel to stop." : ""}`);
    if (autoSend && canSend) {
      const deadline = Date.now() + AUTO_SEND_MS;
      setCountdown(2);
      sendTimer.current = window.setInterval(() => {
        const left = deadline - Date.now();
        if (left <= 0) void doSend(c);
        else setCountdown(Math.ceil(left / 1000));
      }, 200);
    }
  }

  const noSamples = store.samples.length === 0 || store.threshold === null;
  const reason = noSamples
    ? "Not configured: teach signs first."
    : !cameraTrack
      ? "Camera off. Turn on your camera to sign."
      : tracker === "loading"
        ? "Loading hand tracking..."
        : tracker === "error"
          ? "Hand tracking could not load in this browser."
          : !canSend
            ? disabledReason
            : undefined;

  return (
    <div>
      {/* Offscreen (not display:none) so the browser keeps decoding frames. */}
      <video ref={videoRef} muted playsInline aria-hidden="true" tabIndex={-1} className="pointer-events-none fixed -left-[9999px] top-0 h-px w-px opacity-0" />

      <HoldButton
        label="Hold to sign"
        holdingLabel="Signing... release to recognise"
        icon={<Hand aria-hidden="true" className="h-5 w-5" />}
        holding={holding}
        disabled={!!reason}
        describedBy="sign-help"
        className={holding ? "border-violet-900 bg-violet-700 text-white" : "border-violet-900 bg-violet-50 text-violet-950 hover:bg-violet-100"}
        onStart={start}
        onEnd={finish}
      />
      <p id="sign-help" className="mt-1 text-sm text-slate-700">
        {reason ?? "Hold the button or Space, sign a taught phrase, release. Limited prototype: only your taught phrases."}
        {noSamples && (
          <>
            {" "}
            <Link to="/teach" className="font-medium text-blue-800 underline">
              Teach signs
            </Link>
          </>
        )}
      </p>

      {pending && (
        <div
          role="status"
          className={`mt-2 rounded-lg border-2 p-3 ${pending.status === "recognized" ? "border-violet-800 bg-white" : "border-amber-700 bg-amber-50 text-amber-950"}`}
        >
          {pending.status === "recognized" ? (
            <>
              <p className="text-sm text-slate-700">Only you can see this until it is sent.</p>
              <p className="text-2xl font-semibold">{pending.recognized_text}</p>
              <p className="text-sm">Confidence {Math.round(pending.confidence * 100)}%</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button variant="primary" onClick={() => void doSend(pending)} disabled={!canSend}>
                  <Send aria-hidden="true" className="h-5 w-5" />
                  {countdown > 0 ? `Send (auto in ${countdown}s)` : "Send"}
                </Button>
                <Button onClick={cancel}>
                  <X aria-hidden="true" className="h-5 w-5" />
                  Cancel
                </Button>
              </div>
            </>
          ) : (
            <>
              <p className="font-medium">{pending.message}</p>
              <p className="text-sm">Nothing was sent. Please sign again.</p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
