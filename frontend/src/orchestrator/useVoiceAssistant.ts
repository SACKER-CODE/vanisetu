import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { UNKNOWN_REPLY, type CommandMatch, type Intent } from "../agents/voiceCommand";
import { useAnnouncer } from "../delivery/announcer";
import type { Speaker, Spoken } from "../delivery/speaker";
import type { TtsQueue } from "../delivery/ttsQueue";
import { WavRecorder } from "../media/wavRecorder";
import { usePreferences } from "../state/preferences";
import { interpretCommandClip, intentAllowed, wrongPageReply, type CommandPage } from "./commands";

const MAX_COMMAND_MS = 10_000;
const MIN_COMMAND_SEC = 0.4;

/** A handler executes the intent and returns the English confirmation to speak (or null if it spoke itself). */
export type CommandHandler = (m: CommandMatch) => Promise<string | null> | string | null;
export type CommandHandlers = Partial<Record<Intent, CommandHandler>>;

type Options = {
  page: CommandPage;
  speaker: Speaker;
  tts: TtsQueue;
  handlers: CommandHandlers;
  /** Called on press (e.g. mute the call mic so the other person doesn't hear the command). */
  onHoldStart?: () => void | Promise<void>;
  /** Called on release, before the command runs (e.g. restore the call mic). */
  onHoldEnd?: () => void | Promise<void>;
};

/** `reply` is absent when the handler delivered its own result (e.g. repeat, summary panel). */
export type AssistantReply = { heard?: string; reply?: Spoken; error?: boolean };

export function useVoiceAssistant({ page, speaker, tts, handlers, onHoldStart, onHoldEnd }: Options) {
  const { prefs } = usePreferences();
  const { announce } = useAnnouncer();
  const [holding, setHolding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<AssistantReply | null>(null);

  const recorder = useMemo(() => new WavRecorder(), []);
  useEffect(() => () => recorder.cancel(), [recorder]);
  const startPromise = useRef<Promise<boolean> | null>(null);
  const timer = useRef<number | null>(null);

  // Latest values for async callbacks.
  const latest = useRef({ handlers, onHoldStart, onHoldEnd, prefs });
  latest.current = { handlers, onHoldStart, onHoldEnd, prefs };

  const respond = useCallback(
    async (english: string, heard?: string, error = false) => {
      const reply = await speaker.say(english);
      setLast({ heard, reply, error });
      announce(reply.text, error ? "assertive" : "polite");
    },
    [speaker, announce],
  );

  const end = useCallback(async () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
    tts.setHolding(false);
    const started = await startPromise.current;
    startPromise.current = null;
    await latest.current.onHoldEnd?.();
    if (!started || !recorder.active) return;
    const rec = await recorder.stop();
    if (rec.durationSec < MIN_COMMAND_SEC) {
      await respond("That was too short. Hold the assistant button while you speak.", undefined, true);
      return;
    }
    setBusy(true);
    try {
      const res = await interpretCommandClip(rec.blob, latest.current.prefs.input_language);
      if (res.status !== "success" || !res.result) {
        await respond(res.error_message ?? "I didn't catch that. Please try again.", undefined, true);
        return;
      }
      const cmd = res.result;
      if (cmd.intent === "UNKNOWN") {
        await respond(UNKNOWN_REPLY[page], cmd.heard);
        return;
      }
      if (!intentAllowed(page, cmd.intent)) {
        await respond(wrongPageReply(page, cmd.intent), cmd.heard);
        return;
      }
      const handler = latest.current.handlers[cmd.intent];
      if (!handler) {
        await respond(UNKNOWN_REPLY[page], cmd.heard);
        return;
      }
      const reply = await handler(cmd);
      if (reply) await respond(reply, cmd.heard);
      else setLast({ heard: cmd.heard });
    } finally {
      setBusy(false);
    }
  }, [recorder, tts, respond, page]);

  const start = useCallback(() => {
    setHolding(true);
    tts.setHolding(true);
    void latest.current.onHoldStart?.();
    // A separate mic stream: the call mic is muted while the assistant listens.
    startPromise.current = recorder
      .start(null)
      .then(() => true)
      .catch(() => {
        void respond("Microphone unavailable. Check browser permissions.", undefined, true);
        setHolding(false);
        tts.setHolding(false);
        return false;
      });
    timer.current = window.setTimeout(() => void end(), MAX_COMMAND_MS);
  }, [recorder, tts, respond, end]);

  return { holding, busy, last, start, end, respond };
}
