import { CheckCircle2, CircleAlert, CircleDashed, CircleOff } from "lucide-react";
import type { CapabilityState } from "../types";

const STYLES: Record<CapabilityState, { label: string; cls: string; Icon: typeof CheckCircle2 }> = {
  live: { label: "Live", cls: "bg-green-50 text-green-900 border-green-700", Icon: CheckCircle2 },
  limited: { label: "Limited", cls: "bg-amber-50 text-amber-900 border-amber-700", Icon: CircleAlert },
  not_configured: { label: "Not configured", cls: "bg-slate-100 text-slate-800 border-slate-500", Icon: CircleDashed },
  unavailable: { label: "Unavailable", cls: "bg-red-50 text-red-900 border-red-700", Icon: CircleOff },
};

/** Status is conveyed by text and icon, not colour alone. */
export default function CapabilityBadge({ name, state }: { name: string; state: CapabilityState }) {
  const { label, cls, Icon } = STYLES[state];
  return (
    <li className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${cls}`}>
      <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
      <span className="font-medium">{name}:</span>
      <span>{label}</span>
    </li>
  );
}
