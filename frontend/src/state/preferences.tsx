import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import type { Preferences } from "../types";

const STORAGE_KEY = "vaanisetu.prefs.v1";

export const DEFAULT_PREFERENCES: Preferences = {
  display_name: "",
  input_methods: ["speech", "text"],
  output_mode: "captions",
  output_language: "en-IN",
  input_language: "unknown", // auto-detect: forcing en-IN mis-transcribes other languages
  speech_rate: 1,
  caption_size: "L",
  high_contrast: false,
  auto_send_signs: true,
};

function load(): Preferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    return { ...DEFAULT_PREFERENCES, ...(JSON.parse(raw) as Partial<Preferences>) };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

type Ctx = { prefs: Preferences; update: (patch: Partial<Preferences>) => void };

const PreferencesContext = createContext<Ctx | null>(null);

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<Preferences>(load);

  const update = useCallback((patch: Partial<Preferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* storage unavailable: keep in memory */
      }
      return next;
    });
  }, []);

  const value = useMemo(() => ({ prefs, update }), [prefs, update]);
  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences(): Ctx {
  const ctx = useContext(PreferencesContext);
  if (!ctx) throw new Error("usePreferences must be used inside PreferencesProvider");
  return ctx;
}
