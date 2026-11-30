import { LANGUAGES } from "../config/languages";
import { usePreferences } from "../state/preferences";
import type { CaptionSize, MessageSource, OutputMode } from "../types";

const INPUTS: { value: MessageSource; label: string; note?: string }[] = [
  { value: "speech", label: "Voice" },
  { value: "text", label: "Typing" },
  { value: "sign", label: "Sign (taught phrases)", note: "Limited prototype: recognises only phrases you teach on this device." },
];

const OUTPUTS: { value: OutputMode; label: string }[] = [
  { value: "captions", label: "Captions" },
  { value: "audio", label: "Audio" },
  { value: "both", label: "Captions and audio" },
];

const RATES = [
  { value: 0.75, label: "Slower" },
  { value: 1, label: "Normal" },
  { value: 1.25, label: "Faster" },
  { value: 1.5, label: "Fastest" },
];

const SIZES: CaptionSize[] = ["S", "M", "L", "XL"];

/** Shared by the Preferences page and the in-call panel. Changes save immediately. */
export default function PreferencesForm({ compact = false, idPrefix = "pref" }: { compact?: boolean; idPrefix?: string }) {
  const { prefs, update } = usePreferences();
  const id = (s: string) => `${idPrefix}-${s}`;

  const toggleInput = (v: MessageSource) => {
    const has = prefs.input_methods.includes(v);
    const next = has ? prefs.input_methods.filter((m) => m !== v) : [...prefs.input_methods, v];
    if (next.length === 0) return; // keep at least one input method
    update({ input_methods: next });
  };

  const fieldset = "space-y-2 rounded-lg border border-slate-400 p-3";
  const legend = "px-1 font-semibold";

  return (
    <div className={compact ? "space-y-3" : "space-y-5"}>
      {!compact && (
        <div className="space-y-1">
          <label htmlFor={id("name")} className="block font-semibold">
            Display name
          </label>
          <input
            id={id("name")}
            className="min-h-11 w-full max-w-sm rounded-lg border border-slate-500 px-3"
            value={prefs.display_name}
            maxLength={40}
            onChange={(e) => update({ display_name: e.target.value })}
          />
        </div>
      )}

      <fieldset className={fieldset}>
        <legend className={legend}>How I send messages</legend>
        {INPUTS.map((i) => (
          <label key={i.value} className="flex min-h-11 items-center gap-3">
            <input
              type="checkbox"
              className="h-5 w-5"
              checked={prefs.input_methods.includes(i.value)}
              onChange={() => toggleInput(i.value)}
            />
            <span>
              {i.label}
              {i.note && <span className="block text-sm text-slate-700">{i.note}</span>}
            </span>
          </label>
        ))}
      </fieldset>

      {prefs.input_methods.includes("sign") && (
        <label className="flex min-h-11 items-center gap-3">
          <input
            type="checkbox"
            className="h-5 w-5"
            checked={prefs.auto_send_signs}
            onChange={(e) => update({ auto_send_signs: e.target.checked })}
          />
          Auto-send a recognised sign after 2 seconds (you can cancel)
        </label>
      )}

      <div className="space-y-1">
        <label htmlFor={id("input-lang")} className="block font-semibold">
          Language I speak or type
        </label>
        <select
          id={id("input-lang")}
          className="min-h-11 w-full max-w-sm rounded-lg border border-slate-500 bg-white px-3"
          value={prefs.input_language}
          onChange={(e) => update({ input_language: e.target.value })}
        >
          <option value="unknown">Detect automatically</option>
          {LANGUAGES.map((l) => (
            <option key={l.code} value={l.code} disabled={!l.enabled}>
              {l.name} ({l.nativeName}){!l.enabled && l.reason ? ` - ${l.reason}` : ""}
            </option>
          ))}
        </select>
      </div>

      <fieldset className={fieldset}>
        <legend className={legend}>How I receive messages</legend>
        {OUTPUTS.map((o) => (
          <label key={o.value} className="flex min-h-11 items-center gap-3">
            <input
              type="radio"
              name={id("output")}
              className="h-5 w-5"
              checked={prefs.output_mode === o.value}
              onChange={() => update({ output_mode: o.value })}
            />
            {o.label}
          </label>
        ))}
        {prefs.output_mode !== "captions" && (
          <p className="text-sm text-slate-700">Use headphones so read-aloud audio doesn't reach your microphone.</p>
        )}
      </fieldset>

      <div className="space-y-1">
        <label htmlFor={id("output-lang")} className="block font-semibold">
          Language I want to read and hear
        </label>
        <select
          id={id("output-lang")}
          className="min-h-11 w-full max-w-sm rounded-lg border border-slate-500 bg-white px-3"
          value={prefs.output_language}
          onChange={(e) => update({ output_language: e.target.value })}
        >
          {LANGUAGES.map((l) => (
            <option key={l.code} value={l.code} disabled={!l.enabled}>
              {l.name} ({l.nativeName})
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-wrap gap-4">
        <div className="space-y-1">
          <label htmlFor={id("rate")} className="block font-semibold">
            Speech rate
          </label>
          <select
            id={id("rate")}
            className="min-h-11 rounded-lg border border-slate-500 bg-white px-3"
            value={prefs.speech_rate}
            onChange={(e) => update({ speech_rate: Number(e.target.value) })}
          >
            {RATES.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor={id("size")} className="block font-semibold">
            Caption size
          </label>
          <select
            id={id("size")}
            className="min-h-11 rounded-lg border border-slate-500 bg-white px-3"
            value={prefs.caption_size}
            onChange={(e) => update({ caption_size: e.target.value as CaptionSize })}
          >
            {SIZES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
}
