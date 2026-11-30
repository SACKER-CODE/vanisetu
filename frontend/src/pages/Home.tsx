import CapabilityPanel from "../components/CapabilityPanel";

export default function Home() {
  return (
    <main className="mx-auto max-w-3xl p-4 sm:p-8">
      <h1 className="text-3xl font-bold">VaaniSetu</h1>
      <p className="mb-6 mt-1 text-lg text-slate-700">
        Different ways to communicate. One way to connect.
      </p>
      <CapabilityPanel />
    </main>
  );
}
