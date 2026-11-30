import { useEffect, useState } from "react";
import type { BackendCapabilities } from "../types";
import { fetchHealth } from "./api";

/** Backend capability flags, or "unavailable" if the backend can't be reached. */
export function useCapabilities(): BackendCapabilities | "unavailable" | null {
  const [caps, setCaps] = useState<BackendCapabilities | "unavailable" | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    fetchHealth(ctrl.signal)
      .then((h) => setCaps(h.capabilities))
      .catch((e: unknown) => {
        if ((e as Error).name !== "AbortError") setCaps("unavailable");
      });
    return () => ctrl.abort();
  }, []);
  return caps;
}
