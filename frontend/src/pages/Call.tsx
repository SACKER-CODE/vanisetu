import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  LiveKitRoom,
  RoomAudioRenderer,
  VideoTrack,
  useConnectionState,
  useDataChannel,
  useLocalParticipant,
  useRemoteParticipants,
  useRoomContext,
  useTracks,
} from "@livekit/components-react";
import { ConnectionState, DisconnectReason, Track } from "livekit-client";
import {
  Bot,
  Captions,
  CaptionsOff,
  Mic,
  MicOff,
  Pause,
  PhoneOff,
  Play,
  Repeat,
  Settings,
  Snail,
  Video,
  VideoOff,
  AudioLines,
} from "lucide-react";
import AssistantControl from "../components/AssistantControl";
import AssistantPanel, { type PanelResult } from "../components/AssistantPanel";
import Button from "../components/Button";
import HoldButton from "../components/HoldButton";
import MessagePanel from "../components/MessagePanel";
import PreferencesForm from "../components/PreferencesForm";
import SignControl from "../components/SignControl";
import { useAnnouncer } from "../delivery/announcer";
import { CaptionBox, languageName } from "../delivery/captions";
import { Speaker } from "../delivery/speaker";
import { TtsQueue, type TtsState } from "../delivery/ttsQueue";
import { useCapabilities } from "../lib/useCapabilities";
import { WavRecorder } from "../media/wavRecorder";
import { DATA_TOPIC, Orchestrator, encodeMessage } from "../orchestrator/orchestrator";
import { useVoiceAssistant, type CommandHandlers } from "../orchestrator/useVoiceAssistant";
import { usePreferences } from "../state/preferences";
import { useTranscript } from "../state/transcript";
import type { AiStatus } from "../types";
import { formatCode, type CallNavState } from "./Lobby";

const MAX_CLIP_MS = 29_500;
const MIN_CLIP_SEC = 0.4;
const DUCK_VOLUME = 0.3;

export default function Call() {
  const { code = "" } = useParams();
  const location = useLocation();
  const { announce } = useAnnouncer();
  const [lost, setLost] = useState(false);
  const nav = location.state as CallNavState | null;

  const onDisconnected = useCallback(
    (reason?: DisconnectReason) => {
      if (reason === DisconnectReason.CLIENT_INITIATED) return;
      setLost(true);
      announce("Connection lost.", "assertive");
    },
    [announce],
  );

  if (!nav?.token) return <Navigate to={`/lobby/${code}`} replace />;

  return (
    <LiveKitRoom
      serverUrl={nav.livekit_url}
      token={nav.token}
      audio={nav.mic_on}
      video={nav.cam_on}
      connect
      options={{ adaptiveStream: true, dynacast: true }}
      onDisconnected={onDisconnected}
      onError={() => announce("A call error occurred.", "assertive")}
      onMediaDeviceFailure={() => announce("Camera or microphone failed. You can keep using text.", "assertive")}
      className="min-h-screen bg-slate-50"
    >
      <CallView code={code} lost={lost} />
    </LiveKitRoom>
  );
}

const STATUS_TEXT: Record<AiStatus, string> = {
  idle: "AI: Ready",
  processing: "AI: Processing",
  uncertain: "AI: Uncertain",
  unavailable: "AI: Unavailable",
  done: "AI: Done",
};

function CallView({ code, lost }: { code: string; lost: boolean }) {
  const navigate = useNavigate();
  const room = useRoomContext();
  const connection = useConnectionState();
  const { prefs, update: updatePrefs } = usePreferences();
  const { entries, append, patch } = useTranscript();
  const { announce } = useAnnouncer();
  const caps = useCapabilities();
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled } = useLocalParticipant();
  const remotes = useRemoteParticipants();
  const cameraTracks = useTracks([Track.Source.Camera]);

  const [confirmEnd, setConfirmEnd] = useState(false);
  const [showPrefs, setShowPrefs] = useState(false);
  const [captionsOn, setCaptionsOn] = useState(prefs.output_mode !== "audio");
  const [holding, setHolding] = useState(false);
  const [ai, setAi] = useState<{ status: AiStatus; detail?: string }>({ status: "idle" });
  const [ttsState, setTtsState] = useState<TtsState>({ playing: false, paused: false, queued: 0 });
  const [showAssistant, setShowAssistant] = useState(false);
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [results, setResults] = useState<PanelResult[]>([]);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const confirmEndRef = useRef(confirmEnd);
  confirmEndRef.current = confirmEnd;
  const micEnabledRef = useRef(isMicrophoneEnabled);
  micEnabledRef.current = isMicrophoneEnabled;
  const assistantHoldingRef = useRef(false);

  const remote = remotes[0];
  const remoteCam = cameraTracks.find((t) => !t.participant.isLocal);
  const localCam = cameraTracks.find((t) => t.participant.isLocal);

  // Latest values for long-lived objects (orchestrator, TTS callbacks).
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const sendRef = useRef<((m: Uint8Array) => Promise<void>) | null>(null);

  const setStatus = useCallback((status: AiStatus, detail?: string) => setAi({ status, detail }), []);

  const tts = useMemo(() => new TtsQueue(), []);
  useEffect(() => {
    tts.onState = setTtsState;
    tts.onError = (m) => {
      setStatus("uncertain", m);
      announce(m);
    };
    return () => tts.dispose();
  }, [tts, setStatus, announce]);
  const speaker = useMemo(() => new Speaker(tts, () => prefsRef.current), [tts]);

  const orch = useMemo(
    () =>
      new Orchestrator({
        getPrefs: () => prefsRef.current,
        publish: async (msg) => {
          if (!sendRef.current) throw new Error("Not connected");
          await sendRef.current(encodeMessage(msg));
        },
        append,
        patch,
        announce,
        setStatus,
        tts,
      }),
    [append, patch, announce, setStatus, tts],
  );

  const { send } = useDataChannel(DATA_TOPIC, (msg) => void orch.receive(msg.payload));
  sendRef.current = (payload) => send(payload, { reliable: true, topic: DATA_TOPIC });

  // ---- Echo protection: auto-mute my mic while read-aloud plays, restore afterwards. ----
  const autoMuted = useRef(false);
  const userOverride = useRef(false); // user toggled the mic during playback: respect it
  useEffect(() => {
    if (!ttsState.playing && ttsState.queued === 0) userOverride.current = false;
    if (userOverride.current) return;
    if (assistantHoldingRef.current) return; // the assistant button owns the mic while held
    if (ttsState.playing && isMicrophoneEnabled && !autoMuted.current) {
      autoMuted.current = true;
      void localParticipant.setMicrophoneEnabled(false);
    } else if (!ttsState.playing && ttsState.queued === 0 && autoMuted.current) {
      autoMuted.current = false;
      void localParticipant.setMicrophoneEnabled(true);
    }
  }, [ttsState.playing, ttsState.queued, isMicrophoneEnabled, localParticipant]);

  // ---- Announcements ----
  const prevNames = useRef<Set<string>>(new Set());
  useEffect(() => {
    const now = new Set(remotes.map((p) => p.name || "The other person"));
    now.forEach((n) => !prevNames.current.has(n) && announce(`${n} joined the call`));
    prevNames.current.forEach((n) => !now.has(n) && announce(`${n} left the call`));
    prevNames.current = now;
  }, [remotes, announce]);

  useEffect(() => {
    if (connection === ConnectionState.Reconnecting) announce("Connection lost, reconnecting...");
    if (connection === ConnectionState.Connected) announce("Connected");
  }, [connection, announce]);

  useEffect(() => {
    if (confirmEnd) confirmRef.current?.focus();
  }, [confirmEnd]);

  // ---- Hold to speak ----
  const recorder = useMemo(() => new WavRecorder(), []);
  const startPromise = useRef<Promise<boolean> | null>(null);
  const clipTimer = useRef<number | null>(null);
  useEffect(() => () => recorder.cancel(), [recorder]);

  const stopSpeaking = useCallback(async () => {
    if (clipTimer.current !== null) window.clearTimeout(clipTimer.current);
    clipTimer.current = null;
    setHolding(false);
    tts.setHolding(false);
    const started = await startPromise.current;
    startPromise.current = null;
    if (!started || !recorder.active) return;
    const rec = await recorder.stop();
    if (rec.durationSec < MIN_CLIP_SEC) {
      const msg = "That was too short. Hold the button while you speak.";
      setStatus("uncertain", msg);
      announce(msg);
      return;
    }
    await orch.handleSpeechClip(rec.blob);
  }, [recorder, tts, orch, setStatus, announce]);

  const startSpeaking = useCallback(() => {
    setHolding(true);
    tts.setHolding(true);
    setStatus("processing", "Listening... release to send.");
    const pub = localParticipant.getTrackPublication(Track.Source.Microphone);
    const liveTrack = pub && !pub.isMuted ? pub.track?.mediaStreamTrack : null;
    startPromise.current = recorder
      .start(liveTrack)
      .then(() => true)
      .catch(() => {
        const msg = "Microphone unavailable. Check browser permissions, or type your message.";
        setStatus("unavailable", msg);
        announce(msg, "assertive");
        setHolding(false);
        tts.setHolding(false);
        return false;
      });
    clipTimer.current = window.setTimeout(() => {
      announce("Maximum length reached. Sending.");
      void stopSpeaking();
    }, MAX_CLIP_MS);
  }, [localParticipant, recorder, tts, setStatus, announce, stopSpeaking]);

  // ---- Controls ----
  const toggleMic = async () => {
    autoMuted.current = false; // a manual choice overrides auto-mute
    if (ttsState.playing || ttsState.queued > 0) userOverride.current = true;
    try {
      await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled);
      announce(isMicrophoneEnabled ? "Microphone off" : "Microphone on");
    } catch {
      announce("Could not change the microphone. Check browser permissions.", "assertive");
    }
  };

  const toggleCam = async () => {
    try {
      await localParticipant.setCameraEnabled(!isCameraEnabled);
      announce(isCameraEnabled ? "Camera off" : "Camera on");
    } catch {
      announce("Could not change the camera. Check browser permissions.", "assertive");
    }
  };

  const toggleCaptions = () => {
    setCaptionsOn((v) => !v);
    announce(captionsOn ? "Captions off" : "Captions on");
  };

  const togglePause = () => {
    if (ttsState.paused) {
      tts.resume();
      announce("Audio resumed");
    } else {
      tts.pause();
      announce("Audio paused");
    }
  };

  const endCall = async () => {
    tts.stop();
    recorder.cancel();
    announce("Call ended", "assertive");
    await room.disconnect();
    navigate("/end");
  };

  // ---- Assistant (summary / questions), shared by the panel and voice commands ----
  const runAssistant = async (action: "SUMMARIZE" | "EXTRACT_DETAIL" | "ANSWER_FROM_TRANSCRIPT", question?: string) => {
    setShowAssistant(true);
    setAssistantBusy(true);
    try {
      const res = await orch.ask(action, entriesRef.current, question);
      const id = crypto.randomUUID();
      const ts = new Date().toISOString();
      if (!res.result) {
        const shown = await speaker.say(res.error_message ?? "The assistant could not answer.");
        setResults((r) => [{ id, ts, shown, error: true }, ...r]);
        announce(shown.text, "assertive");
        return;
      }
      const english = res.result.uncertain ? `Please verify. ${res.result.answer}` : res.result.answer;
      const shown = await speaker.say(english);
      setResults((r) => [{ id, ts, answer: res.result, shown }, ...r]);
      announce(shown.text);
    } finally {
      setAssistantBusy(false);
    }
  };

  // ---- Voice commands ("Hold for assistant") ----
  const assistantMic = useRef<{ restore: boolean } | null>(null);
  const setMic = async (on: boolean) => {
    autoMuted.current = false;
    if (ttsState.playing || ttsState.queued > 0) userOverride.current = true;
    await localParticipant.setMicrophoneEnabled(on);
  };
  const commandHandlers: CommandHandlers = {
    MUTE_MIC: async () => {
      if (!micEnabledRef.current) return "Your microphone is already off.";
      await setMic(false);
      return "Microphone off.";
    },
    UNMUTE_MIC: async () => {
      if (micEnabledRef.current) return "Your microphone is already on.";
      await setMic(true);
      return "Microphone on.";
    },
    TOGGLE_CAMERA: async (m) => {
      const on = m.on ?? !isCameraEnabled;
      await localParticipant.setCameraEnabled(on);
      return on ? "Camera on." : "Camera off.";
    },
    TOGGLE_CAPTIONS: (m) => {
      const on = m.on ?? !captionsOn;
      setCaptionsOn(on);
      return on ? "Captions on." : "Captions off.";
    },
    CHANGE_LANGUAGE: (m) => {
      if (!m.language) return null;
      updatePrefs({ output_language: m.language });
      prefsRef.current = { ...prefsRef.current, output_language: m.language }; // speak the reply in it now
      const name = languageName(m.language);
      return `Language changed to ${name}. You will read and hear messages in ${name}.`;
    },
    REPEAT_MESSAGE: async () => {
      await orch.repeat(false);
      return orch.hasReceived ? null : "There is no message to repeat yet.";
    },
    REPEAT_SLOW: async () => {
      await orch.repeat(true);
      return orch.hasReceived ? null : "There is no message to repeat yet.";
    },
    SUMMARIZE: async () => {
      await runAssistant("SUMMARIZE");
      return null;
    },
    EXTRACT_DETAIL: async (m) => {
      await runAssistant("EXTRACT_DETAIL", m.question);
      return null;
    },
    END_CALL: () => {
      setConfirmEnd(true);
      return "End the call? Say yes or press Confirm.";
    },
    CONFIRM: async () => {
      if (!confirmEndRef.current) return "There is nothing to confirm.";
      await endCall();
      return null;
    },
    CANCEL: () => {
      if (!confirmEndRef.current) return "There is nothing to cancel.";
      setConfirmEnd(false);
      return "OK, staying in the call.";
    },
  };
  const voice = useVoiceAssistant({
    page: "call",
    speaker,
    tts,
    handlers: commandHandlers,
    // Mute the call mic while the assistant listens, so the other person doesn't hear the command.
    onHoldStart: async () => {
      assistantHoldingRef.current = true;
      const on = micEnabledRef.current;
      assistantMic.current = { restore: on };
      if (on) await localParticipant.setMicrophoneEnabled(false);
    },
    onHoldEnd: async () => {
      assistantHoldingRef.current = false;
      const saved = assistantMic.current;
      assistantMic.current = null;
      if (saved?.restore) await localParticipant.setMicrophoneEnabled(true);
    },
  });

  const connected = connection === ConnectionState.Connected;
  const canSend = connected && !!remote;
  const disabledReason = !connected
    ? "Not connected. Messages will be available when the connection returns."
    : !remote
      ? "Waiting for the other person to join."
      : undefined;

  const sttState = caps === null ? "checking" : caps === "unavailable" ? "unavailable" : caps.stt;
  const speechDisabledReason =
    sttState === "not_configured"
      ? "Speech is not configured on this server."
      : sttState === "unavailable"
        ? "Speech service unavailable (server unreachable)."
        : !canSend
          ? disabledReason
          : undefined;

  const assistantDisabledReason =
    sttState === "not_configured"
      ? "Not configured: voice commands need speech recognition on the server."
      : sttState === "unavailable"
        ? "Voice commands unavailable (server unreachable)."
        : undefined;
  const llmState = caps === null ? "checking" : caps === "unavailable" ? "unavailable" : caps.llm;
  const panelDisabledReason =
    llmState === "not_configured"
      ? "Summary is not configured in this prototype."
      : llmState === "unavailable"
        ? "The server can't be reached."
        : undefined;

  const latestReceived = [...entries].reverse().find((e) => !e.is_local);
  const showSpeech = prefs.input_methods.includes("speech");
  const showText = prefs.input_methods.includes("text");
  const showSign = prefs.input_methods.includes("sign");

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4 p-3 sm:p-4">
      <RoomAudioRenderer volume={ttsState.playing ? DUCK_VOLUME : 1} />

      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold">
          Call <span className="font-mono tracking-widest">{formatCode(code)}</span>
        </h1>
        <div className="flex flex-wrap gap-2">
          <p
            role="status"
            className={`rounded-full border px-3 py-1 text-sm ${
              ai.status === "uncertain" || ai.status === "unavailable"
                ? "border-amber-700 bg-amber-50 text-amber-950"
                : "border-slate-500 bg-white"
            }`}
          >
            {STATUS_TEXT[ai.status]}
          </p>
          <p role="status" className="rounded-full border border-slate-500 bg-white px-3 py-1 text-sm">
            {connection === ConnectionState.Connected && "Connected"}
            {connection === ConnectionState.Connecting && "Connecting..."}
            {connection === ConnectionState.Reconnecting && "Connection lost, reconnecting..."}
            {connection === ConnectionState.Disconnected && "Disconnected"}
          </p>
        </div>
      </header>

      {lost && (
        <div role="alert" className="rounded-lg border border-red-700 bg-red-50 p-3 text-red-900">
          <p className="font-medium">Connection lost.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Link
              to={`/lobby/${code}`}
              className="inline-flex min-h-11 items-center rounded-lg border border-blue-800 bg-blue-700 px-4 font-medium text-white"
            >
              Rejoin
            </Link>
            <Link to="/" className="inline-flex min-h-11 items-center rounded-lg border border-slate-500 bg-white px-4 font-medium">
              Home
            </Link>
          </div>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex flex-col gap-3">
          {/* Remote video: large. Nothing is drawn over it so a signer is never covered. */}
          <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-slate-900">
            {remoteCam ? (
              <VideoTrack trackRef={remoteCam} className="h-full w-full object-contain" />
            ) : (
              <div className="flex h-full items-center justify-center p-4 text-center text-lg text-white">
                {remote ? (
                  <p>{remote.name || "The other person"}'s camera is off</p>
                ) : (
                  <p>
                    Waiting for the other person to join.
                    <br />
                    Share code <span className="font-mono font-bold tracking-widest">{formatCode(code)}</span>
                  </p>
                )}
              </div>
            )}
          </div>

          <p className="flex flex-wrap items-center gap-x-2 text-sm text-slate-800">
            <span>
              <span className="font-medium">You speak:</span>{" "}
              {prefs.input_language === "unknown" ? "Auto-detect" : languageName(prefs.input_language)}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <span className="font-medium">You receive:</span> {languageName(prefs.output_language)} (
              {prefs.output_mode === "both" ? "captions and audio" : prefs.output_mode})
            </span>
            <button
              type="button"
              className="min-h-11 px-2 font-medium text-blue-800 underline"
              onClick={() => setShowPrefs(true)}
            >
              Change
            </button>
          </p>

          {captionsOn && <CaptionBox entry={latestReceived} size={prefs.caption_size} />}

          {ai.detail && (
            <p className={`text-sm ${ai.status === "uncertain" || ai.status === "unavailable" ? "text-amber-950" : "text-slate-700"}`}>
              {ai.detail}
            </p>
          )}
          {autoMuted.current && ttsState.playing && (
            <p className="text-sm text-slate-700">Your microphone is paused while audio plays.</p>
          )}

          <div className="flex flex-wrap items-start gap-3">
            {/* Local video: small, beside the controls, never overlapping the remote video. */}
            <div className="w-40 shrink-0 overflow-hidden rounded-lg bg-slate-800 sm:w-56">
              {localCam ? (
                <VideoTrack trackRef={localCam} className="aspect-video w-full -scale-x-100 object-cover" aria-label="Your camera" />
              ) : (
                <div className="flex aspect-video items-center justify-center text-sm text-white">Your camera is off</div>
              )}
            </div>

            <div className="flex min-w-0 flex-1 flex-col gap-2">
              {showSpeech && (
                <div>
                  <HoldButton
                    label="Hold to speak"
                    holdingLabel="Listening... release to send"
                    icon={<AudioLines aria-hidden="true" className="h-5 w-5" />}
                    holding={holding}
                    disabled={!!speechDisabledReason}
                    describedBy={speechDisabledReason ? "speech-disabled" : "speech-help"}
                    className={holding ? "border-green-900 bg-green-700 text-white" : "border-green-900 bg-green-50 text-green-950 hover:bg-green-100"}
                    onStart={startSpeaking}
                    onEnd={() => void stopSpeaking()}
                  />
                  {speechDisabledReason ? (
                    <p id="speech-disabled" className="mt-1 text-sm text-slate-700">
                      {sttState === "not_configured" ? "Not configured: " : ""}
                      {speechDisabledReason}
                    </p>
                  ) : (
                    <p id="speech-help" className="mt-1 text-sm text-slate-700">
                      Hold with mouse or touch, or hold Space. Adds a caption and translation of what you say.
                    </p>
                  )}
                </div>
              )}

              {showSign && (
                <SignControl
                  cameraTrack={localCam?.publication.track?.mediaStreamTrack ?? null}
                  orch={orch}
                  canSend={canSend}
                  disabledReason={disabledReason}
                  autoSend={prefs.auto_send_signs}
                  onHoldingChange={(h) => tts.setHolding(h)}
                />
              )}

              <AssistantControl
                holding={voice.holding}
                busy={voice.busy}
                last={voice.last}
                disabledReason={assistantDisabledReason}
                examples={`"repeat slowly", "summarise", "mute", "end call".`}
                onStart={voice.start}
                onEnd={() => void voice.end()}
              />

              <div role="toolbar" aria-label="Call controls" className="flex flex-wrap gap-2">
                <Button onClick={toggleMic} aria-pressed={!isMicrophoneEnabled}>
                  {isMicrophoneEnabled ? <Mic aria-hidden="true" className="h-5 w-5" /> : <MicOff aria-hidden="true" className="h-5 w-5" />}
                  {isMicrophoneEnabled ? "Mute mic" : "Unmute mic"}
                </Button>
                <Button onClick={toggleCam} aria-pressed={!isCameraEnabled}>
                  {isCameraEnabled ? <Video aria-hidden="true" className="h-5 w-5" /> : <VideoOff aria-hidden="true" className="h-5 w-5" />}
                  {isCameraEnabled ? "Camera off" : "Camera on"}
                </Button>
                <Button onClick={toggleCaptions} aria-pressed={captionsOn}>
                  {captionsOn ? <Captions aria-hidden="true" className="h-5 w-5" /> : <CaptionsOff aria-hidden="true" className="h-5 w-5" />}
                  {captionsOn ? "Hide captions" : "Show captions"}
                </Button>
                <Button onClick={() => void orch.repeat(false)}>
                  <Repeat aria-hidden="true" className="h-5 w-5" />
                  Repeat
                </Button>
                <Button onClick={() => void orch.repeat(true)}>
                  <Snail aria-hidden="true" className="h-5 w-5" />
                  Repeat slowly
                </Button>
                <Button onClick={togglePause} aria-pressed={ttsState.paused} disabled={!ttsState.playing && !ttsState.paused}>
                  {ttsState.paused ? <Play aria-hidden="true" className="h-5 w-5" /> : <Pause aria-hidden="true" className="h-5 w-5" />}
                  {ttsState.paused ? "Resume audio" : "Pause audio"}
                </Button>
                <Button onClick={() => setShowAssistant((v) => !v)} aria-expanded={showAssistant} aria-controls="assistant-panel">
                  <Bot aria-hidden="true" className="h-5 w-5" />
                  Assistant panel
                </Button>
                <Button onClick={() => setShowPrefs((v) => !v)} aria-expanded={showPrefs} aria-controls="call-prefs">
                  <Settings aria-hidden="true" className="h-5 w-5" />
                  Preferences
                </Button>
                <Button variant="danger" onClick={() => setConfirmEnd(true)}>
                  <PhoneOff aria-hidden="true" className="h-5 w-5" />
                  End call
                </Button>
              </div>
            </div>
          </div>

          {confirmEnd && (
            <div
              role="alertdialog"
              aria-labelledby="end-title"
              aria-modal="false"
              onKeyDown={(e) => e.key === "Escape" && setConfirmEnd(false)}
              className="rounded-lg border border-red-700 bg-white p-4"
            >
              <p id="end-title" className="font-medium">
                End the call? Press Confirm, or hold the assistant button and say "yes".
              </p>
              <div className="mt-2 flex gap-2">
                <Button ref={confirmRef} variant="danger" onClick={endCall}>
                  Confirm end call
                </Button>
                <Button onClick={() => setConfirmEnd(false)}>Cancel</Button>
              </div>
            </div>
          )}

          {showPrefs && (
            <section id="call-prefs" aria-labelledby="call-prefs-heading" className="rounded-lg border border-slate-400 bg-white p-4">
              <h2 id="call-prefs-heading" className="mb-3 text-lg font-semibold">
                Preferences (apply immediately)
              </h2>
              <PreferencesForm compact idPrefix="call-pref" />
            </section>
          )}

          {showAssistant && (
            <AssistantPanel
              results={results}
              entries={entries}
              busy={assistantBusy}
              disabledReason={panelDisabledReason}
              onAsk={(action, q) => void runAssistant(action, q)}
              onReadAloud={(r) => void speaker.say(r.shown.english, { force: true })}
            />
          )}
        </div>

        <MessagePanel
          entries={entries}
          canSend={canSend}
          showInput={showText}
          disabledReason={disabledReason}
          onSend={(t) => orch.sendText(t)}
        />
      </div>
    </div>
  );
}
