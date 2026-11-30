import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Hand, Phone, Settings, Video } from "lucide-react";
import Button from "../components/Button";
import CapabilityPanel from "../components/CapabilityPanel";
import { useAnnouncer } from "../delivery/announcer";
import { ApiError, createCall } from "../lib/api";
import { usePreferences } from "../state/preferences";
import { useTranscript } from "../state/transcript";

export default function Home() {
  const navigate = useNavigate();
  const { prefs, update } = usePreferences();
  const { announce } = useAnnouncer();
  const { clear: clearTranscript } = useTranscript();
  const [joinCode, setJoinCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
