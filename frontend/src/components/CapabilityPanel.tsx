import { useEffect, useState } from "react";
import { fetchHealth } from "../lib/api";
import type { BackendCapabilities, CapabilityState } from "../types";
import CapabilityBadge from "./CapabilityBadge";

const ISL_STORAGE_KEY = "vaanisetu.isl.samples.v1";

/** Sign recognition runs in the browser, so its status is derived here, not from the backend. */
function signState(): CapabilityState {
  try {
    const raw = localStorage.getItem(ISL_STORAGE_KEY);
    if (!raw) return "not_configured";
    const parsed = JSON.parse(raw) as { samples?: unknown[] };
    return Array.isArray(parsed.samples) && parsed.samples.length > 0 ? "limited" : "not_configured";
  } catch {
    return "not_configured";
  }
}

export default function CapabilityPanel() {
  const [caps, setCaps] = useState<BackendCapabilities | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    fetchHealth(ctrl.signal)
      .then((h) => setCaps(h.capabilities))
      .catch((e: unknown) => {
        if ((e as Error).name !== "AbortError") setError(true);
      });
    return () => ctrl.abort();
  }, []);

  const backend = (key: keyof BackendCapabilities): CapabilityState =>
    error ? "unavailable" : caps ? caps[key] : "not_configured";

  return (
    <section aria-labelledby="caps-heading" aria-busy={!caps && !error}>
      <h2 id="caps-heading" className="mb-2 text-lg font-semibold">
        AI capability status
      </h2>
      {error && (
        <p role="alert" className="mb-2 text-red-900">
          Backend unreachable. AI features are unavailable; calls and text messages can still work.
        </p>
      )}
      {!caps && !error ? (
        <p>Checking...</p>
      ) : (
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <CapabilityBadge name="Video call" state={backend("livekit")} />
          <CapabilityBadge name="Speech to text" state={backend("stt")} />
          <CapabilityBadge name="Translation" state={backend("translate")} />
          <CapabilityBadge name="Text to speech" state={backend("tts")} />
          <CapabilityBadge name="Summary assistant" state={backend("llm")} />
          <CapabilityBadge name="Sign recognition" state={signState()} />
        </ul>
      )}
    </section>
  );
}
