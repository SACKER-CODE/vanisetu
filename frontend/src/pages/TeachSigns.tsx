import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Circle, Download, FlaskConical, Hand, Trash2, Upload } from "lucide-react";
import { classifyCapture, evaluate, noHandFraction, toSampleVector } from "../agents/signRecognition";
import Button from "../components/Button";
import HoldButton from "../components/HoldButton";
import SignLimitedNotice from "../components/SignLimitedNotice";
import { useAnnouncer } from "../delivery/announcer";
import { useHandCapture, type CaptureResult } from "../media/useHandCapture";
import {
  emptyStore,
  loadStore,
  parseStore,
  saveStore,
  storageBytes,
  withCalibration,
  type SignStoreData,
} from "../state/signStore";

const MIN_MS = 500;
const MAX_MS = 4000;
const TARGET_SAMPLES = 5;

type CameraState = "starting" | "ok" | "denied" | "error";

function pct(x: number | null): string {
  return x === null ? "-" : `${Math.round(x * 100)}%`;
}

export default function TeachSigns() {
  const { announce } = useAnnouncer();
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [camera, setCamera] = useState<CameraState>("starting");
  const [store, setStore] = useState<SignStoreData>(loadStore);
  const [recording, setRecording] = useState<string | null>(null); // phrase being recorded, or "__test__"
  const [notice, setNotice] = useState<{ kind: "ok" | "warn"; text: string } | null>(null);
  const [newPhrase, setNewPhrase] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const autoStop = useRef<number | null>(null);

  const { state: tracker, handsVisible, begin, end } = useHandCapture(videoRef, canvasRef, true);
  const ev = useMemo(() => evaluate(store.samples), [store.samples]);

  // Camera for Teach Mode (not in a call).
  useEffect(() => {
    let stream: MediaStream | null = null;
    let cancelled = false;
    navigator.mediaDevices
      .getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        if (videoRef.current) videoRef.current.srcObject = s;
        setCamera("ok");
      })
      .catch((e: DOMException) => setCamera(e?.name === "NotAllowedError" ? "denied" : "error"));
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const commit = (next: SignStoreData) => {
    const calibrated = withCalibration(next);
    const err = saveStore(calibrated);
    setStore(calibrated);
    if (err) setNotice({ kind: "warn", text: err });
  };

  const say = (kind: "ok" | "warn", text: string) => {
    setNotice({ kind, text });
    announce(text);
  };

  const ready = camera === "ok" && tracker === "ready";

  // Refs so the 4 s auto-stop timer never sees stale state, and side effects run exactly once.
  const recordingRef = useRef<string | null>(null);
  const storeRef = useRef(store);
  storeRef.current = store;

  const startCapture = (target: string) => {
    if (!ready || recordingRef.current) return;
    if (!begin()) return;
    recordingRef.current = target;
    setRecording(target);
    setNotice(null);
    autoStop.current = window.setTimeout(() => finishCapture(target), MAX_MS);
  };

  const finishCapture = (target: string) => {
    if (recordingRef.current !== target) return;
    if (autoStop.current !== null) window.clearTimeout(autoStop.current);
    autoStop.current = null;
    recordingRef.current = null;
    setRecording(null);
    handleCapture(target, end());
  };

  const handleCapture = (target: string, { frames, durationMs }: CaptureResult) => {
    const store = storeRef.current;
    if (durationMs < MIN_MS) return say("warn", "Too short. Hold for at least half a second while you sign.");
    if (target === "__test__") {
      const c = classifyCapture(frames, store.samples, store.threshold);
      const extra =
        c.status === "recognized" || c.status === "low_confidence" ? ` (confidence ${pct(c.confidence)})` : "";
      return say(c.status === "recognized" ? "ok" : "warn", `Test result: ${c.message}${extra}`);
    }
    if (noHandFraction(frames) > 0.7) {
      return say("warn", "I couldn't see your hands in most of that recording. Sample not saved.");
    }
    const vector = toSampleVector(frames);
    if (!vector) return say("warn", "I couldn't see your hands. Sample not saved.");
    const sample = { id: crypto.randomUUID(), label: target, vector, created: new Date().toISOString() };
    commit({ ...store, samples: [...store.samples, sample] });
    const count = store.samples.filter((s) => s.label === target).length + 1;
    say("ok", `Saved sample ${count} for "${target}".`);
  };

  const addPhrase = (e: FormEvent) => {
    e.preventDefault();
    const p = newPhrase.trim().slice(0, 60);
    if (!p) return;
    if (store.phrases.some((x) => x.toLowerCase() === p.toLowerCase())) return say("warn", `"${p}" is already in the list.`);
    commit({ ...store, phrases: [...store.phrases, p] });
    setNewPhrase("");
    say("ok", `Added "${p}".`);
  };

  const removePhrase = (p: string) => {
    commit({ ...store, phrases: store.phrases.filter((x) => x !== p), samples: store.samples.filter((s) => s.label !== p) });
    say("ok", `Removed "${p}" and its samples.`);
  };

  const deleteLastSample = (p: string) => {
    const idx = store.samples.map((s) => s.label).lastIndexOf(p);
    if (idx < 0) return;
    commit({ ...store, samples: store.samples.filter((_, i) => i !== idx) });
    say("ok", `Deleted the last sample for "${p}".`);
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(store)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `vaanisetu-signs-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importJson = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const data = parseStore(JSON.parse(await file.text()));
      commit(data);
      say("ok", `Imported ${data.samples.length} samples.`);
    } catch (err) {
      say("warn", err instanceof Error ? err.message : "Import failed.");
    }
  };

  const deleteAll = () => {
    commit(emptyStore());
    setConfirmDelete(false);
    say("ok", "All taught signs deleted from this device.");
  };

  const counts = (p: string) => store.samples.filter((s) => s.label === p).length;
  const kb = Math.round(storageBytes(store) / 1024);

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold">Teach signs</h1>
        <SignLimitedNotice />
        <p className="text-slate-800">
          Teach the app your own signs. For each phrase, hold <strong>Record sample</strong> (or hold Space while it is
          focused), sign the phrase, then release. Aim for {TARGET_SAMPLES} samples per phrase, with small natural
          variations. Learn the signs from{" "}
          <a className="font-medium text-blue-800 underline" href="https://islrtc.nic.in" target="_blank" rel="noreferrer">
            ISLRTC reference videos
          </a>
          . Everything stays on this device.
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section aria-labelledby="cam-heading" className="space-y-2">
          <h2 id="cam-heading" className="text-lg font-semibold">
            Camera
          </h2>
          <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-slate-900">
            <video ref={videoRef} autoPlay playsInline muted className="h-full w-full -scale-x-100 object-contain" aria-label="Your camera, with hand landmarks drawn on top" />
            <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full -scale-x-100 object-contain" />
          </div>
          <p role="status" className="text-sm">
            {camera === "starting" && "Starting camera..."}
            {camera === "denied" && "Camera permission denied. Allow the camera in your browser's address bar, then reload."}
            {camera === "error" && "Camera unavailable. Close other apps using it, then reload."}
            {camera === "ok" && tracker === "loading" && "Loading hand tracking model..."}
            {camera === "ok" && tracker === "error" && "Hand tracking could not load in this browser."}
            {ready && `Hands visible: ${handsVisible}`}
            {recording && " · Recording..."}
          </p>
        </section>

        <section aria-labelledby="eval-heading" className="space-y-3">
          <h2 id="eval-heading" className="text-lg font-semibold">
            How well it recognises your signs
          </h2>
          <p>
            Leave-one-out accuracy: <strong>{pct(ev.overall.accuracy)}</strong>
            {ev.overall.evaluated > 0 && ` (${ev.overall.correct} of ${ev.overall.evaluated} samples)`}
          </p>
          <p className="text-sm text-slate-700">
            Each sample is checked against all the others. Shown for phrases with 3 or more samples. This measures only
            your own signs on this device. It is not a general accuracy figure.
          </p>
          <p className="text-sm text-slate-700">
            Rejection threshold: {store.threshold === null ? "not set (teach at least 2 samples of a phrase)" : store.threshold.toFixed(3)}
            {" · "}Storage used: {kb} KB
          </p>

          <div className="rounded-lg border border-slate-400 p-3">
            <h3 className="font-semibold">Test a sign</h3>
            <p className="mb-2 text-sm text-slate-700">
              Try a taught sign, and also try random hand-waving. Random movement should come back as "I don't
              recognise that sign".
            </p>
            <HoldButton
              label="Hold to test"
              holdingLabel="Signing... release to test"
              icon={<FlaskConical aria-hidden="true" className="h-5 w-5" />}
              holding={recording === "__test__"}
              disabled={!ready || store.threshold === null || (!!recording && recording !== "__test__")}
              className="border-slate-600 bg-white hover:bg-slate-100"
              onStart={() => startCapture("__test__")}
              onEnd={() => finishCapture("__test__")}
            />
          </div>

          {notice && (
            <p
              role="status"
              className={`rounded-lg border p-3 ${notice.kind === "ok" ? "border-green-700 bg-green-50 text-green-950" : "border-amber-700 bg-amber-50 text-amber-950"}`}
            >
              {notice.text}
            </p>
          )}
        </section>
      </div>

      <section aria-labelledby="phrases-heading" className="space-y-3">
        <h2 id="phrases-heading" className="text-lg font-semibold">
          Phrases
        </h2>
        <ul className="divide-y divide-slate-300 rounded-lg border border-slate-400">
          {store.phrases.map((p) => {
            const n = counts(p);
            const acc = ev.perPhrase[p]?.accuracy ?? null;
            return (
              <li key={p} className="flex flex-wrap items-center gap-3 p-3">
                <Hand aria-hidden="true" className="h-5 w-5 shrink-0" />
                <span className="min-w-40 flex-1 text-lg font-medium">{p}</span>
                <span className="text-sm">
                  {n} / {TARGET_SAMPLES} samples
                  {n >= 3 && ` · accuracy ${pct(acc)}`}
                </span>
                <HoldButton
                  label="Record sample"
                  holdingLabel="Recording... release"
                  icon={<Circle aria-hidden="true" className="h-4 w-4 fill-current" />}
                  holding={recording === p}
                  disabled={!ready || (!!recording && recording !== p)}
                  className={recording === p ? "border-red-900 bg-red-700 text-white" : "border-red-800 bg-white text-red-900 hover:bg-red-50"}
                  describedBy="record-help"
                  onStart={() => startCapture(p)}
                  onEnd={() => finishCapture(p)}
                />
                <Button onClick={() => deleteLastSample(p)} disabled={n === 0} aria-label={`Delete last sample for ${p}`}>
                  Undo last
                </Button>
                <Button variant="ghost" onClick={() => removePhrase(p)} aria-label={`Remove phrase ${p}`}>
                  <Trash2 aria-hidden="true" className="h-5 w-5" />
                </Button>
              </li>
            );
          })}
        </ul>
        <p id="record-help" className="text-sm text-slate-700">
          Hold for 0.5 to 4 seconds. Recording stops automatically at 4 seconds.
        </p>
        <form onSubmit={addPhrase} className="flex flex-wrap items-end gap-2">
          <div>
            <label htmlFor="new-phrase" className="block font-medium">
              Add a phrase
            </label>
            <input
              id="new-phrase"
              className="min-h-11 w-64 rounded-lg border border-slate-500 px-3"
              value={newPhrase}
              maxLength={60}
              onChange={(e) => setNewPhrase(e.target.value)}
            />
          </div>
          <Button type="submit">Add</Button>
        </form>
      </section>

      <section aria-labelledby="data-heading" className="space-y-2">
        <h2 id="data-heading" className="text-lg font-semibold">
          Your data
        </h2>
        <div className="flex flex-wrap gap-2">
          <Button onClick={exportJson} disabled={store.samples.length === 0}>
            <Download aria-hidden="true" className="h-5 w-5" />
            Export JSON
          </Button>
          <Button onClick={() => fileRef.current?.click()}>
            <Upload aria-hidden="true" className="h-5 w-5" />
            Import JSON
          </Button>
          <input ref={fileRef} type="file" accept="application/json,.json" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={importJson} />
          <Button variant="danger" onClick={() => setConfirmDelete(true)} disabled={store.samples.length === 0}>
            <Trash2 aria-hidden="true" className="h-5 w-5" />
            Delete all
          </Button>
        </div>
        {confirmDelete && (
          <div role="alertdialog" aria-labelledby="del-title" className="rounded-lg border border-red-700 p-3">
            <p id="del-title" className="font-medium">
              Delete all {store.samples.length} taught samples from this device?
            </p>
            <div className="mt-2 flex gap-2">
              <Button variant="danger" onClick={deleteAll} autoFocus>
                Confirm delete all
              </Button>
              <Button onClick={() => setConfirmDelete(false)}>Cancel</Button>
            </div>
          </div>
        )}
      </section>

      <Link to="/" className="inline-flex min-h-11 items-center rounded-lg border border-slate-500 px-4 font-medium">
        Back to home
      </Link>
    </main>
  );
}
