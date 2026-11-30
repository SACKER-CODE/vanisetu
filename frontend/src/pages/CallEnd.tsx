import { Link } from "react-router-dom";

/** Phase 1: minimal. Transcript download, clear and summary arrive in Phase 5. */
export default function CallEnd() {
  return (
    <main className="mx-auto max-w-3xl space-y-6 p-4 sm:p-8">
      <h1 className="text-2xl font-bold">Call ended</h1>
      <p>Nothing from this call was saved on the server.</p>
      <Link
        to="/"
        className="inline-flex min-h-11 items-center rounded-lg border border-blue-800 bg-blue-700 px-4 font-medium text-white"
      >
        Return home
      </Link>
    </main>
  );
}
