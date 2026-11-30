import { useEffect, useMemo, useRef, useState } from "react";
import { spellDigits } from "../agents/voiceCommand";
import { Speaker } from "../delivery/speaker";
import { TtsQueue } from "../delivery/ttsQueue";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { Copy, LogIn } from "lucide-react";
import Button from "../components/Button";
import { useAnnouncer } from "../delivery/announcer";
import { ApiError, fetchToken } from "../lib/api";
import { usePreferences } from "../state/preferences";

type DeviceState = "checking" | "ok" | "denied" | "missing" | "error";

export type CallNavState = {
  token: string;
  livekit_url: string;
  mic_on: boolean;
  cam_on: boolean;
};

function classify(err: unknown): DeviceState {
  const name = (err as DOMException)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return "denied";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "missing";
  return "error";
}

async function tryGet(constraints: MediaStreamConstraints): Promise<{ stream?: MediaStream; state: DeviceState }> {
  try {
    return { stream: await navigator.mediaDevices.getUserMedia(constraints), state: "ok" };
  } catch (e) {
    return { state: classify(e) };
  }
}

const DEVICE_TEXT: Record<DeviceState, string> = {
  checking: "Checking...",
  ok: "Working",
  denied: "Permission denied",
  missing: "Not found",
  error: "Unavailable (it may be in use by another app)",
};

export function formatCode(code: string): string {
  return `${code.slice(0, 3)} ${code.slice(3)}`;
}

export default function Lobby() {
  const { code = "" } = useParams();
  const navigate = useNavigate();
  const { prefs } = usePreferences();
  const { announce } = useAnnouncer();

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cam, setCam] = useState<DeviceState>("checking");
  const [mic, setMic] = useState<DeviceState>("checking");
  const [level, setLevel] = useState(0);
  const [copied, setCopied] = useState(false);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const validCode = /^\d{6}$/.test(code);

  // Spoken readiness, if this user's output includes audio. Stops when leaving the lobby.
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const tts = useMemo(() => new TtsQueue(), []);
  const [readyText, setReadyText] = useState<string | null>(null);
  useEffect(() => {
    if (!validCode || prefsRef.current.output_mode === "captions") return;
    const abort = new AbortController();
    const speaker = new Speaker(tts, () => prefsRef.current);
    void speaker.say(`Ready to join call ${spellDigits(code)}. Press Join.`, { signal: abort.signal }).then((s) => {
      if (!abort.signal.aborted) setReadyText(s.text);
    });
    return () => {
      abort.abort();
      tts.stop();
    };
  }, [tts, code, validCode]);
  useEffect(() => () => tts.dispose(), [tts]);

  // Camera preview + mic level meter. Released when leaving the lobby so LiveKit can open them.
  useEffect(() => {
    if (!validCode) return;
    let cancelled = false;
    let raf = 0;
    let audioCtx: AudioContext | null = null;

    (async () => {
      const both = await tryGet({ video: true, audio: true });
      let stream = both.stream;
      if (!stream) {
        const v = await tryGet({ video: true });
        const a = await tryGet({ audio: true });
        setCam(v.state);
        setMic(a.state);
        const tracks = [...(v.stream?.getTracks() ?? []), ...(a.stream?.getTracks() ?? [])];
        stream = tracks.length ? new MediaStream(tracks) : undefined;
      } else {
        setCam("ok");
        setMic("ok");
      }
      if (cancelled) {
        stream?.getTracks().forEach((t) => t.stop());
        return;
      }
      if (!stream) return;
      streamRef.current = stream;
      if (videoRef.current && stream.getVideoTracks().length) {
        videoRef.current.srcObject = stream;
      }
      if (stream.getAudioTracks().length) {
        audioCtx = new AudioContext();
        const src = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 512;
        src.connect(analyser);
        const buf = new Uint8Array(analyser.fftSize);
        let last = 0;
        const tick = (t: number) => {
          raf = requestAnimationFrame(tick);
          if (t - last < 66) return;
          last = t;
          analyser.getByteTimeDomainData(buf);
          let sum = 0;
          for (const v of buf) sum += ((v - 128) / 128) ** 2;
          setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 4));
        };
        raf = requestAnimationFrame(tick);
      }
    })();

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      void audioCtx?.close();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [validCode]);

  useEffect(() => {
    if (cam === "checking" || mic === "checking") return;
    if (cam !== "ok" || mic !== "ok") {
      announce("Camera or microphone is not available. You can still join with text only.", "polite");
    }
  }, [cam, mic, announce]);

  if (!validCode) return <Navigate to="/" replace />;
  if (!prefs.display_name.trim()) return <Navigate to="/" replace />;

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      announce("Call code copied");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Could not copy. Please read the code out instead.");
    }
  };

  const onJoin = async () => {
    setError(null);
    setJoining(true);
    try {
      const { token, livekit_url } = await fetchToken(code, prefs.display_name.trim());
      // Release lobby devices before LiveKit opens them.
      streamRef.current?.getTracks().forEach((t) => t.stop());
      const state: CallNavState = { token, livekit_url, mic_on: mic === "ok", cam_on: cam === "ok" };
      navigate(`/call/${code}`, { state });
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : "Could not join the call.";
      setError(msg);
      announce(msg, "assertive");
      setJoining(false);
    }
  };

  const checking = cam === "checking" || mic === "checking";
  const anyBlocked = cam === "denied" || mic === "denied";

  return (
    <main className="mx-auto max-w-4xl space-y-6 p-4 sm:p-8">
      <h1 className="text-2xl font-bold">Ready to join</h1>
      {readyText && prefs.output_mode !== "captions" && <p className="text-slate-800">{readyText}</p>}

      <section aria-labelledby="code-heading" className="flex flex-wrap items-center gap-4">
        <h2 id="code-heading" className="sr-only">
          Call code
        </h2>
        <p className="text-lg">
          Call code
          <span className="ml-3 font-mono text-4xl font-bold tracking-widest" aria-label={code.split("").join(" ")}>
            {formatCode(code)}
          </span>
        </p>
        <Button onClick={onCopy}>
          <Copy aria-hidden="true" className="h-5 w-5" />
          {copied ? "Copied" : "Copy code"}
        </Button>
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        <div>
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            aria-label="Your camera preview"
            className="aspect-video w-full rounded-lg bg-slate-900 -scale-x-100 object-cover"
          />
        </div>

        <section aria-labelledby="devices-heading" className="space-y-3">
          <h2 id="devices-heading" className="text-lg font-semibold">
            Devices
          </h2>
          <p>
            <span className="font-medium">Camera:</span> {DEVICE_TEXT[cam]}
          </p>
          <p>
            <span className="font-medium">Microphone:</span> {DEVICE_TEXT[mic]}
          </p>
          {mic === "ok" && (
            <div>
              <span id="mic-level-label" className="text-sm">
                Microphone level (speak to test)
              </span>
              <div
                role="meter"
                aria-labelledby="mic-level-label"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(level * 100)}
                className="mt-1 h-4 w-full overflow-hidden rounded border border-slate-500 bg-slate-100"
              >
                <div className="h-full bg-green-700 transition-[width]" style={{ width: `${level * 100}%` }} />
              </div>
            </div>
          )}

          {anyBlocked && (
            <div className="rounded-lg border border-amber-700 bg-amber-50 p-3 text-amber-950">
              <p className="font-medium">To allow camera or microphone:</p>
              <ol className="ml-5 list-decimal">
                <li>Click the camera or lock icon in your browser's address bar.</li>
                <li>Set Camera and Microphone to Allow.</li>
                <li>Reload this page.</li>
              </ol>
              <p className="mt-2">You can still join and use typed messages.</p>
            </div>
          )}
          {(cam === "error" || mic === "error") && (
            <p className="text-amber-950">Close other apps using the camera or microphone, then reload.</p>
          )}
        </section>
      </div>

      {error && (
        <p role="alert" className="rounded-lg border border-red-700 bg-red-50 p-3 text-red-900">
          {error}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={onJoin} disabled={joining || checking}>
          <LogIn aria-hidden="true" className="h-5 w-5" />
          {joining ? "Joining..." : checking ? "Checking devices..." : "Join"}
        </Button>
        <Link to="/" className="inline-flex min-h-11 items-center rounded-lg border border-slate-500 px-4 font-medium">
          Cancel
        </Link>
      </div>
    </main>
  );
}
