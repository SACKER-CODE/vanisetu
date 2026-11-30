import { Bot } from "lucide-react";
import HoldButton from "./HoldButton";
import type { AssistantReply } from "../orchestrator/useVoiceAssistant";

type Props = {
  holding: boolean;
  busy: boolean;
  last: AssistantReply | null;
  disabledReason?: string;
  examples: string;
  onStart: () => void;
  onEnd: () => void;
};

/** "Hold for assistant": distinct colour, icon and label from Hold to speak. Never sends anything to the other person. */
export default function AssistantControl({ holding, busy, last, disabledReason, examples, onStart, onEnd }: Props) {
  return (
    <div className="space-y-2">
      <HoldButton
        label={busy ? "Assistant: working..." : "Hold for assistant"}
        holdingLabel="Assistant listening... release when done"
        icon={<Bot aria-hidden="true" className="h-5 w-5" />}
        holding={holding}
        disabled={!!disabledReason || busy}
        describedBy="assistant-help"
        className={
          holding
            ? "border-violet-950 bg-violet-800 text-white"
            : "border-violet-900 bg-violet-50 text-violet-950 hover:bg-violet-100"
        }
        onStart={onStart}
        onEnd={onEnd}
      />
      <p id="assistant-help" className="text-sm text-slate-700">
        {disabledReason ?? `Commands only; the other person doesn't hear them. Try: ${examples}`}
      </p>
      {last && (
        <div
          className={`rounded-lg border p-3 ${last.error ? "border-amber-700 bg-amber-50 text-amber-950" : "border-violet-800 bg-white"}`}
        >
          {last.heard && (
            <p className="text-sm text-slate-700">
              You said: <q>{last.heard}</q>
            </p>
          )}
          {last.reply && (
            <p className="font-medium" lang={last.reply.language.slice(0, 2)}>
              {last.reply.text}
            </p>
          )}
          {last.reply && last.reply.text !== last.reply.english && (
            <p className="text-sm text-slate-700" lang="en">
              {last.reply.english}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
