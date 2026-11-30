import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import type { TranscriptEntry } from "../types";

/** In-memory only: never persisted. Cleared on tab close or explicit Clear. */
type Ctx = {
  entries: TranscriptEntry[];
  /** Returns false if an entry with this id already exists (deduplication). */
  append: (entry: TranscriptEntry) => boolean;
  patch: (id: string, patch: Partial<TranscriptEntry>) => void;
  clear: () => void;
};

const TranscriptContext = createContext<Ctx | null>(null);

export function TranscriptProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<TranscriptEntry[]>([]);
  const seen = useRef<Set<string>>(new Set());

  const append = useCallback((entry: TranscriptEntry) => {
    if (seen.current.has(entry.id)) return false;
    seen.current.add(entry.id);
    setEntries((prev) => [...prev, entry]);
    return true;
  }, []);

  const patch = useCallback((id: string, p: Partial<TranscriptEntry>) => {
    setEntries((prev) => prev.map((e) => (e.id === id ? { ...e, ...p } : e)));
  }, []);

  const clear = useCallback(() => {
    seen.current = new Set();
    setEntries([]);
  }, []);

  const value = useMemo(() => ({ entries, append, patch, clear }), [entries, append, patch, clear]);
  return <TranscriptContext.Provider value={value}>{children}</TranscriptContext.Provider>;
}

export function useTranscript(): Ctx {
  const ctx = useContext(TranscriptContext);
  if (!ctx) throw new Error("useTranscript must be used inside TranscriptProvider");
  return ctx;
}
