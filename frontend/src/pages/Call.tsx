import { useCallback, useEffect, useRef, useState } from "react";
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
import { Mic, MicOff, PhoneOff, Video, VideoOff } from "lucide-react";
import Button from "../components/Button";
import MessagePanel from "../components/MessagePanel";
import { useAnnouncer } from "../delivery/announcer";
import {
  DATA_TOPIC,
  createOutgoingMessage,
  decodeMessage,
  encodeMessage,
  toTranscriptEntry,
} from "../orchestrator/orchestrator";
import { usePreferences } from "../state/preferences";
import { useTranscript } from "../state/transcript";
import { formatCode, type CallNavState } from "./Lobby";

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
      <RoomAudioRenderer />
    </LiveKitRoom>
  );
}

function CallView({ code, lost }: { code: string; lost: boolean }) {
  const navigate = useNavigate();
  const room = useRoomContext();
  const connection = useConnectionState();
  const { prefs } = usePreferences();
  const { entries, append } = useTranscript();
  const { announce } = useAnnouncer();
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled } = useLocalParticipant();
  const remotes = useRemoteParticipants();
  const cameraTracks = useTracks([Track.Source.Camera]);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const confirmRef = useRef<HTMLButtonElement>(null);

  const remote = remotes[0];
  const remoteCam = cameraTracks.find((t) => !t.participant.isLocal);
  const localCam = cameraTracks.find((t) => t.participant.isLocal);

  // Incoming messages: validate -> dedupe/append -> announce.
  const { send } = useDataChannel(DATA_TOPIC, (msg) => {
    const decoded = decodeMessage(msg.payload);
    if (!decoded) return;
    if (append(toTranscriptEntry(decoded, false))) {
      announce(`${decoded.sender_name} says: ${decoded.original_text}`);
    }
  });

  // Announce joins and leaves.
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

  const sendText = async (text: string) => {
    const msg = createOutgoingMessage({
      sender_name: prefs.display_name.trim() || "Guest",
      source: "text",
      text,
      source_language_code: prefs.input_language,
    });
    await send(encodeMessage(msg), { reliable: true, topic: DATA_TOPIC });
    append(toTranscriptEntry(msg, true));
  };

  const toggleMic = async () => {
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

  const endCall = async () => {
    announce("Call ended", "assertive");
    await room.disconnect();
    navigate("/end");
  };

  const connected = connection === ConnectionState.Connected;
  const canSend = connected && !!remote;
  const disabledReason = !connected
    ? "Not connected. Messages will be available when the connection returns."
    : !remote
      ? "Waiting for the other person to join."
      : undefined;

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4 p-3 sm:p-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold">
          Call <span className="font-mono tracking-widest">{formatCode(code)}</span>
        </h1>
        <p role="status" className="rounded-full border border-slate-500 bg-white px-3 py-1 text-sm">
          {connection === ConnectionState.Connected && "Connected"}
          {connection === ConnectionState.Connecting && "Connecting..."}
          {connection === ConnectionState.Reconnecting && "Connection lost, reconnecting..."}
          {connection === ConnectionState.Disconnected && "Disconnected"}
        </p>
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
          {remote && <p className="text-sm text-slate-700">{remote.name || "The other person"}</p>}

          <div className="flex flex-wrap items-start gap-3">
            {/* Local video: small, beside the controls, never overlapping the remote video. */}
            <div className="w-40 shrink-0 overflow-hidden rounded-lg bg-slate-800 sm:w-56">
              {localCam ? (
                <VideoTrack trackRef={localCam} className="aspect-video w-full -scale-x-100 object-cover" aria-label="Your camera" />
              ) : (
                <div className="flex aspect-video items-center justify-center text-sm text-white">Your camera is off</div>
              )}
            </div>

            <div role="toolbar" aria-label="Call controls" className="flex flex-wrap gap-2">
              <Button onClick={toggleMic} aria-pressed={!isMicrophoneEnabled}>
                {isMicrophoneEnabled ? <Mic aria-hidden="true" className="h-5 w-5" /> : <MicOff aria-hidden="true" className="h-5 w-5" />}
                {isMicrophoneEnabled ? "Mute mic" : "Unmute mic"}
              </Button>
              <Button onClick={toggleCam} aria-pressed={!isCameraEnabled}>
                {isCameraEnabled ? <Video aria-hidden="true" className="h-5 w-5" /> : <VideoOff aria-hidden="true" className="h-5 w-5" />}
                {isCameraEnabled ? "Camera off" : "Camera on"}
              </Button>
              <Button variant="danger" onClick={() => setConfirmEnd(true)}>
                <PhoneOff aria-hidden="true" className="h-5 w-5" />
                End call
              </Button>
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
                End the call?
              </p>
              <div className="mt-2 flex gap-2">
                <Button ref={confirmRef} variant="danger" onClick={endCall}>
                  Confirm end call
                </Button>
                <Button onClick={() => setConfirmEnd(false)}>Cancel</Button>
              </div>
            </div>
          )}
        </div>

        <MessagePanel entries={entries} canSend={canSend} disabledReason={disabledReason} onSend={sendText} />
      </div>
    </div>
  );
}
