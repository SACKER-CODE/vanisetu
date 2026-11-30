import { Link } from "react-router-dom";
import { usePreferences } from "../state/preferences";

/** Phase 1: display name only. Input/output/language preferences arrive in Phase 2. */
export default function PreferencesPage() {
  const { prefs, update } = usePreferences();
  return (
    <main className="mx-auto max-w-3xl space-y-6 p-4 sm:p-8">
      <h1 className="text-2xl font-bold">Preferences</h1>
      <div className="space-y-2">
        <label htmlFor="pref-name" className="block font-medium">
          Display name
        </label>
        <input
          id="pref-name"
          className="min-h-11 w-full max-w-sm rounded-lg border border-slate-500 px-3"
          value={prefs.display_name}
          maxLength={40}
          onChange={(e) => update({ display_name: e.target.value })}
        />
      </div>
      <p className="text-slate-700">Saved on this device automatically.</p>
      <Link to="/" className="inline-flex min-h-11 items-center rounded-lg border border-slate-500 px-4 font-medium">
        Back to home
      </Link>
    </main>
  );
}
