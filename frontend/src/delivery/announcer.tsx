import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";

/**
 * Screen-reader announcements. "polite" for messages and status changes,
 * "assertive" only for errors and call ending. Rapid polite updates are batched.
 */
type Politeness = "polite" | "assertive";
type Ctx = { announce: (text: string, politeness?: Politeness) => void };

const AnnouncerContext = createContext<Ctx | null>(null);
const BATCH_MS = 400;

export function AnnouncerProvider({ children }: { children: ReactNode }) {
  const [polite, setPolite] = useState("");
  const [assertive, setAssertive] = useState("");
  const pending = useRef<string[]>([]);
  const timer = useRef<number | null>(null);

  const announce = useCallback((text: string, politeness: Politeness = "polite") => {
    if (politeness === "assertive") {
      // Clear first so repeating the same text is still announced.
      setAssertive("");
      window.setTimeout(() => setAssertive(text), 50);
      return;
    }
    pending.current.push(text);
    if (timer.current !== null) return;
    timer.current = window.setTimeout(() => {
      setPolite(pending.current.join(". "));
      pending.current = [];
      timer.current = null;
    }, BATCH_MS);
  }, []);

  const value = useMemo(() => ({ announce }), [announce]);
  return (
    <AnnouncerContext.Provider value={value}>
      {children}
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {polite}
      </div>
      <div aria-live="assertive" aria-atomic="true" className="sr-only">
        {assertive}
      </div>
    </AnnouncerContext.Provider>
  );
}

export function useAnnouncer(): Ctx {
  const ctx = useContext(AnnouncerContext);
  if (!ctx) throw new Error("useAnnouncer must be used inside AnnouncerProvider");
  return ctx;
}
