import { Link } from "react-router-dom";
import PreferencesForm from "../components/PreferencesForm";

export default function PreferencesPage() {
  return (
    <main className="mx-auto max-w-3xl space-y-6 p-4 sm:p-8">
      <h1 className="text-2xl font-bold">Preferences</h1>
      <p className="text-slate-700">
        Choose how you send and receive messages. Saved on this device only. You can also change these during a call.
      </p>
      <PreferencesForm />
      <Link to="/" className="inline-flex min-h-11 items-center rounded-lg border border-slate-500 px-4 font-medium">
        Back to home
      </Link>
    </main>
  );
}
