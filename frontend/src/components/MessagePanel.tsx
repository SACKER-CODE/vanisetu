import { useEffect, useRef, useState, type FormEvent } from "react";
import { Send } from "lucide-react";
import { SOURCE_META, captionText, languageName } from "../delivery/captions";
import type { TranscriptEntry } from "../types";
import Button from "./Button";

function time(ts: string): string {
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

type Props = {
  entries: TranscriptEntry[];
  canSend: boolean;
  showInput: boolean;
  disabledReason?: string;
  onSend: (text: string) => Promise<void>;
};

export default function MessagePanel({ entries, canSend, showInput, disabledReason, onSend }: Props) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entries.length]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || !canSend) return;
    setSending(true);
    setError(null);
    try {
      await onSend(text);
      setDraft("");
    } catch {
      setError("Message not sent. Check your connection and try again.");
    } finally {
      setSending(false);
    }
  };

  return (
    <section aria-labelledby="messages-heading" className="flex min-h-0 flex-col rounded-lg border border-slate-400 bg-white">
      <h2 id="messages-heading" className="border-b border-slate-300 px-3 py-2 text-lg font-semibold">
        Messages
      </h2>
      <ol ref={listRef} className="min-h-40 flex-1 space-y-3 overflow-y-auto p-3" aria-label="Conversation">
        {entries.length === 0 && <li className="text-slate-600">No messages yet.</li>}
        {entries.map((m) => {
          const { label, Icon } = SOURCE_META[m.source];
          const { main, original } = captionText(m);
          return (
            <li key={m.id} className={m.is_local ? "text-right" : ""}>
              <p className="text-sm text-slate-700">
                <span className="font-medium">{m.is_local ? "You" : m.speaker}</span>
                {" · "}
                <Icon aria-hidden="true" className="inline h-4 w-4" />
                <span className="sr-only">{label}</span>
                {" · "}
                <time dateTime={m.ts}>{time(m.ts)}</time>
              </p>
              <p
                className={`mt-1 inline-block rounded-lg px-3 py-2 text-lg ${
                  m.is_local ? "bg-blue-50 text-slate-900" : "bg-slate-100 text-slate-900"
                }`}
              >
                {main}
              </p>
              {original && (
                <p className="mt-1 text-sm text-slate-700">
                  {languageName(m.source_language_code)}: {original}
                </p>
              )}
              {m.translation_message && <p className="mt-1 text-sm text-amber-900">{m.translation_message}</p>}
            </li>
          );
        })}
      </ol>
      {showInput && <form onSubmit={submit} className="space-y-1 border-t border-slate-300 p-3">
        <label htmlFor="message-input" className="block font-medium">
          Type a message
        </label>
        <div className="flex gap-2">
          <input
            id="message-input"
            className="min-h-11 min-w-0 flex-1 rounded-lg border border-slate-500 px-3"
            value={draft}
            maxLength={2000}
            autoComplete="off"
            onChange={(e) => setDraft(e.target.value)}
            aria-describedby={!canSend && disabledReason ? "message-disabled" : undefined}
          />
          <Button type="submit" variant="primary" disabled={!canSend || sending || !draft.trim()}>
            <Send aria-hidden="true" className="h-5 w-5" />
            Send
          </Button>
        </div>
        {!canSend && disabledReason && (
          <p id="message-disabled" className="text-sm text-slate-700">
            {disabledReason}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-red-900">
            {error}
          </p>
        )}
      </form>}
    </section>
  );
}
