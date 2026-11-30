import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Copy, Hand, LogIn, Phone, Settings, Video } from "lucide-react";
import { spellDigits } from "../agents/voiceCommand";
import AssistantControl from "../components/AssistantControl";
import Button from "../components/Button";
import CapabilityPanel from "../components/CapabilityPanel";
import { useAnnouncer } from "../delivery/announcer";
import { languageName } from "../delivery/captions";
import { Speaker } from "../delivery/speaker";
import { TtsQueue } from "../delivery/ttsQueue";
import { ApiError, createCall } from "../lib/api";
import { useCapabilities } from "../lib/useCapabilities";
import { useVoiceAssistant, type CommandHandlers } from "../orchestrator/useVoiceAssistant";
import { usePreferences } from "../state/preferences";
import { useTranscript } from "../state/transcript";
import { formatCode } from "./Lobby";

export default function Home() {
  const navigate = useNavigate();
  const { prefs, update } = usePreferences();
  const { announce } = useAnnouncer();
  const { clear: clearTranscript } = useTranscript();
  const caps = useCapabilities();
  const [joinCode, setJoinCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Created by voice: shown large and read aloud before going to the lobby. */
  const [createdCode, setCreatedCode] = useState<string | null>(null);
  /** Heard by voice: read back and waiting for confirmation. */
  const [pendingJoin, setPendingJoin] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const pendingJoinRef = useRef(pendingJoin);
  pendingJoinRef.current = pendingJoin;
  const tts = useMemo(() => new TtsQueue(), []);
  useEffect(() => {
    tts.onError = (m) => announce(m);
    return () => tts.dispose();
  }, [tts, announce]);
  const speaker = useMemo(() => new Speaker(tts, () => prefsRef.current), [tts]);

  const goToLobby = (code: string) => {
    clearTranscript();
    navigate(`/lobby/${code}`);
  };

  const commandHandlers: CommandHandlers = {
    CREATE_CALL: async () => {
      if (!prefsRef.current.display_name.trim()) {
        document.getElementById("display-name")?.focus();
        return "Please type your name first, then try again.";
      }
      try {
        const { code } = await createCall();
        setPendingJoin(null);
        setCreatedCode(code);
        return `Your call code is ${spellDigits(code)}. Share it, then press Continue to lobby.`;
      } catch (e) {
        return e instanceof ApiError ? e.message : "Could not start a call.";
      }
    },
    JOIN_CALL: (m) => {
      if (!m.code) return "Say join call, then the six digits of the code.";
      setCreatedCode(null);
      setPendingJoin(m.code);
      return `Join call ${spellDigits(m.code)}? Say yes or press Confirm.`;
    },
    CHANGE_LANGUAGE: (m) => {
      if (!m.language) return null;
      update({ output_language: m.language });
      prefsRef.current = { ...prefsRef.current, output_language: m.language };
      const name = languageName(m.language);
      return `Language changed to ${name}. You will read and hear messages in ${name}.`;
    },
    CONFIRM: () => {
      const code = pendingJoinRef.current;
      if (!code) return "There is nothing to confirm.";
      if (!prefsRef.current.display_name.trim()) {
        document.getElementById("display-name")?.focus();
        return "Please type your name first, then say yes again.";
      }
      setPendingJoin(null);
      goToLobby(code);
      return null;
    },
    CANCEL: () => {
      if (!pendingJoinRef.current) return "There is nothing to cancel.";
      setPendingJoin(null);
      return "Cancelled.";
    },
  };
  const voice = useVoiceAssistant({ page: "home", speaker, tts, handlers: commandHandlers });

  const sttState = caps === null ? "checking" : caps === "unavailable" ? "unavailable" : caps.stt;
  const assistantDisabledReason =
    sttState === "not_configured"
      ? "Not configured: voice commands need speech recognition on the server."
      : sttState === "unavailable"
        ? "Voice commands unavailable (server unreachable)."
        : undefined;

  const onCopy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      announce("Call code copied");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      showError("Could not copy. Please read the code out instead.");
    }
  };

  const showError = (msg: string) => {
    setError(msg);
    announce(msg, "assertive");
  };

  const requireName = (): boolean => {
    if (prefs.display_name.trim()) return true;
    showError("Please enter your name first.");
    document.getElementById("display-name")?.focus();
    return false;
  };

  const onStart = async () => {
    setError(null);
    if (!requireName()) return;
    setBusy(true);
    try {
      const { code } = await createCall();
      clearTranscript();
      navigate(`/lobby/${code}`);
    } catch (e) {
      showError(e instanceof ApiError ? e.message : "Could not start a call.");
    } finally {
      setBusy(false);
    }
  };

  const onJoin = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!requireName()) return;
    const digits = joinCode.replace(/\D/g, "");
    if (digits.length !== 6) {
      showError("A call code is exactly 6 digits.");
      return;
    }
    clearTranscript();
    navigate(`/lobby/${digits}`);
  };

  return (
    <main className="mx-auto max-w-3xl space-y-8 p-4 sm:p-8">
      <header>
        <h1 className="text-3xl font-bold">VaaniSetu</h1>
        <p className="mt-1 text-lg text-slate-700">Different ways to communicate. One way to connect.</p>
      </header>

      {error && (
        <p role="alert" className="rounded-lg border border-red-700 bg-red-50 p-3 text-red-900">
          {error}
        </p>
      )}

      <section aria-labelledby="name-heading" className="space-y-2">
        <h2 id="name-heading" className="text-lg font-semibold">
          Your name
        </h2>
        <label htmlFor="display-name" className="block">
          Name shown to the other person
        </label>
        <input
          id="display-name"
          className="min-h-11 w-full max-w-sm rounded-lg border border-slate-500 px-3"
          value={prefs.display_name}
          maxLength={40}
          autoComplete="nickname"
          onChange={(e) => update({ display_name: e.target.value })}
        />
      </section>

      <section aria-labelledby="call-heading" className="space-y-4">
        <h2 id="call-heading" className="text-lg font-semibold">
          Call
        </h2>
        <AssistantControl
          holding={voice.holding}
          busy={voice.busy}
          last={voice.last}
          disabledReason={assistantDisabledReason}
          examples={`"start a call", "join call 4 8 2 1 9 0", "change language to Telugu".`}
          onStart={voice.start}
          onEnd={() => void voice.end()}
        />

        {createdCode && (
          <div className="space-y-3 rounded-lg border border-blue-800 bg-blue-50 p-4">
            <p className="text-lg">
              Your call code
              <span
                className="ml-3 font-mono text-4xl font-bold tracking-widest"
                aria-label={spellDigits(createdCode)}
              >
                {formatCode(createdCode)}
              </span>
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={() => goToLobby(createdCode)}>
                <LogIn aria-hidden="true" className="h-5 w-5" />
                Continue to lobby
              </Button>
              <Button onClick={() => void onCopy(createdCode)}>
                <Copy aria-hidden="true" className="h-5 w-5" />
                {copied ? "Copied" : "Copy code"}
              </Button>
            </div>
          </div>
        )}

        {pendingJoin && (
          <div role="alertdialog" aria-labelledby="join-confirm" className="space-y-3 rounded-lg border border-blue-800 bg-white p-4">
            <p id="join-confirm" className="text-lg">
              Join call{" "}
              <span className="font-mono text-2xl font-bold tracking-widest" aria-label={spellDigits(pendingJoin)}>
                {formatCode(pendingJoin)}
              </span>
              ?
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="primary"
                onClick={() => {
                  if (!requireName()) return;
                  const code = pendingJoin;
                  setPendingJoin(null);
                  goToLobby(code);
                }}
              >
                Confirm
              </Button>
              <Button onClick={() => setPendingJoin(null)}>Cancel</Button>
            </div>
          </div>
        )}

        <Button variant="primary" onClick={onStart} disabled={busy}>
          <Video aria-hidden="true" className="h-5 w-5" />
          {busy ? "Starting..." : "Start a call"}
        </Button>

        <form onSubmit={onJoin} className="flex flex-wrap items-end gap-2">
          <div>
            <label htmlFor="join-code" className="block">
              6-digit call code
            </label>
            <input
              id="join-code"
              inputMode="numeric"
              autoComplete="off"
              pattern="[0-9 ]*"
              maxLength={11}
              className="min-h-11 w-48 rounded-lg border border-slate-500 px-3 text-lg tracking-widest"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
            />
          </div>
          <Button type="submit">
            <Phone aria-hidden="true" className="h-5 w-5" />
            Join a call
          </Button>
        </form>
      </section>

      <nav aria-label="More" className="flex flex-wrap gap-2">
        <Link
          to="/preferences"
          className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-500 px-4 py-2 font-medium hover:bg-slate-100"
        >
          <Settings aria-hidden="true" className="h-5 w-5" />
          Preferences
        </Link>
        <Link
          to="/teach"
          className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-500 px-4 py-2 font-medium hover:bg-slate-100"
        >
          <Hand aria-hidden="true" className="h-5 w-5" />
          Teach signs
        </Link>
      </nav>

      <CapabilityPanel />
    </main>
  );
}
