import { Hand, Keyboard, Mic } from "lucide-react";
import { LANGUAGES } from "../config/languages";
import type { CaptionSize, MessageSource, TranscriptEntry } from "../types";

export const SOURCE_META: Record<MessageSource, { label: string; Icon: typeof Mic }> = {
  speech: { label: "Spoken", Icon: Mic },
  sign: { label: "Signed", Icon: Hand },
  text: { label: "Typed", Icon: Keyboard },
};

const SIZE_CLASS: Record<CaptionSize, string> = {
  S: "text-lg",
  M: "text-xl",
  L: "text-3xl",
  XL: "text-5xl",
};

export function languageName(code: string): string {
  if (code === "unknown") return "unknown language";
  return LANGUAGES.find((l) => l.code === code)?.name ?? code;
}

/** Text to show for an entry: translated if available, else the original. */
export function captionText(e: TranscriptEntry): { main: string; original?: string } {
  if (!e.is_local && e.translation_status === "success" && e.translated_text) {
    return { main: e.translated_text, original: e.original_text };
  }
  return { main: e.original_text };
}

/**
 * Large caption for the latest received message. Rendered BESIDE/BELOW the video,
 * never over it, so a signer's hands and face stay visible.
 */
export function CaptionBox({ entry, size }: { entry: TranscriptEntry | undefined; size: CaptionSize }) {
  if (!entry) {
    return (
      <div className="rounded-lg border border-slate-400 bg-white p-4 text-slate-600">
        Captions will appear here.
      </div>
    );
  }
  const { label, Icon } = SOURCE_META[entry.source];
  const { main, original } = captionText(entry);
  const pending = entry.translation_status === "pending";
  return (
    <div className="rounded-lg border-2 border-slate-800 bg-white p-4" aria-label="Latest caption">
      <p className="flex items-center gap-2 text-sm text-slate-700">
        <Icon aria-hidden="true" className="h-4 w-4" />
        <span>
          {entry.speaker} · {label}
          {entry.confidence !== undefined && ` · ${Math.round(entry.confidence * 100)}% confidence`}
        </span>
      </p>
      <p className={`mt-1 font-semibold leading-snug text-slate-950 ${SIZE_CLASS[size]}`} lang={entry.display_language}>
        {main}
      </p>
      {pending && <p className="mt-1 text-sm text-slate-700">Translating...</p>}
      {original && (
        <p className="mt-2 text-base text-slate-700">
          <span className="sr-only">Original, </span>
          {languageName(entry.source_language_code)}: {original}
        </p>
      )}
      {entry.translation_message && <p className="mt-2 text-sm font-medium text-amber-900">{entry.translation_message}</p>}
    </div>
  );
}
