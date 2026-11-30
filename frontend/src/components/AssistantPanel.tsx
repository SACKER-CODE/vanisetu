import { useState, type FormEvent } from "react";
import { AlertTriangle, FileText, MessageCircleQuestion, Volume2 } from "lucide-react";
import Button from "./Button";
import type { AssistantAnswer } from "../agents/assistant";
import type { Spoken } from "../delivery/speaker";
import type { TranscriptEntry } from "../types";

export type PanelResult = {
  id: string;
  ts: string;
  /** Present when the assistant answered (possibly uncertain). */
  answer?: AssistantAnswer;
  /** What was shown/spoken: the answer, or the error message, in the user's language. */
  shown: Spoken;
  error?: boolean;
};

type Props = {
  results: PanelResult[];
  entries: TranscriptEntry[];
  busy: boolean;
  disabledReason?: string;
  onAsk: (action: "SUMMARIZE" | "ANSWER_FROM_TRANSCRIPT", question?: string) => void;
  onReadAloud: (r: PanelResult) => void;
};

function time(ts: string): string {
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/** Assistant panel: summaries and answers with the quoted transcript lines they come from. */
export default function AssistantPanel({ results, entries, busy, disabledReason, onAsk, onReadAloud }: Props) {
  const [question, setQuestion] = useState("");
  const byId = new Map(entries.map((e) => [e.id, e]));
  const disabled = busy || !!disabledReason;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const q = question.trim();
    if (!q || disabled) return;
    onAsk("ANSWER_FROM_TRANSCRIPT", q);
    setQuestion("");
  };

  return (
    <section id="assistant-panel" aria-labelledby="assistant-heading" className="space-y-3 rounded-lg border border-violet-800 bg-white p-4">
      <h2 id="assistant-heading" className="text-lg font-semibold">
        Assistant
      </h2>
      <p className="text-sm text-slate-700">
        Answers only from this call's transcript, with the lines it used. It can be wrong: check the quoted lines.
      </p>
      {disabledReason && <p className="text-sm text-amber-950">Not configured: {disabledReason}</p>}

      <div className="flex flex-wrap gap-2">
        <Button onClick={() => onAsk("SUMMARIZE")} disabled={disabled}>
          <FileText aria-hidden="true" className="h-5 w-5" />
          {busy ? "Working..." : "Summarise"}
        </Button>
      </div>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1">
          <label htmlFor="assistant-question" className="block text-sm font-medium">
            Ask a question about the call
          </label>
          <input
            id="assistant-question"
            className="min-h-11 w-full rounded-lg border border-slate-500 px-3"
            value={question}
            maxLength={300}
            placeholder="When is the appointment?"
            onChange={(e) => setQuestion(e.target.value)}
          />
        </div>
        <Button type="submit" disabled={disabled || !question.trim()}>
          <MessageCircleQuestion aria-hidden="true" className="h-5 w-5" />
          Ask
        </Button>
      </form>

      <ol className="space-y-3" aria-label="Assistant answers, newest first">
        {results.map((r) => (
          <li key={r.id} className={`rounded-lg border p-3 ${r.error || r.answer?.uncertain ? "border-amber-700 bg-amber-50" : "border-slate-400"}`}>
            <p className="text-sm text-slate-700">
              {r.answer?.action === "SUMMARIZE" ? "Summary" : r.answer?.question ? <>Question: <q>{r.answer.question}</q></> : "Assistant"}
              {" · "}
              {time(r.ts)}
            </p>
            {r.answer?.uncertain && (
              <p className="mt-1 flex items-center gap-1 font-semibold text-amber-950">
                <AlertTriangle aria-hidden="true" className="h-4 w-4" />
                Please verify
              </p>
            )}
            <p className="mt-1 text-lg" lang={r.shown.language.slice(0, 2)}>
              {r.shown.text}
            </p>
            {r.shown.text !== r.shown.english && (
              <p className="text-sm text-slate-700" lang="en">
                {r.shown.english}
              </p>
            )}
            {r.answer?.extracted_value && (
              <p className="mt-1 text-sm">
                Detail: <strong>{r.answer.extracted_value}</strong>
              </p>
            )}

            {r.answer && (
              <div className="mt-2">
                <p className="text-sm font-medium">
                  {r.answer.source_ids.length ? "From these lines:" : "No supporting line found in the transcript."}
                </p>
                <ul className="mt-1 space-y-1">
                  {r.answer.source_ids.map((id) => {
                    const e = byId.get(id);
                    if (!e) return null;
                    return (
                      <li key={id} className="border-l-4 border-violet-700 pl-2 text-sm">
                        <span className="text-slate-700">
                          {time(e.ts)} · {e.speaker}:
                        </span>{" "}
                        <q>{e.original_text}</q>
                        {e.english_text && e.english_text !== e.original_text && (
                          <span className="block text-slate-700" lang="en">
                            (English: {e.english_text})
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {!r.error && (
              <Button className="mt-2" onClick={() => onReadAloud(r)}>
                <Volume2 aria-hidden="true" className="h-5 w-5" />
                Read aloud
              </Button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
