export default function Loading() {
  return <div className="px-6 md:px-12 py-12 max-w-6xl mx-auto" role="status" aria-live="polite">
    <p className="text-ink-2">Loading your household...</p>
    <div className="mt-6 grid gap-4" aria-hidden="true">
      {[0, 1, 2].map((key) => <div key={key} className="h-24 rounded-card bg-paper-2 motion-safe:animate-pulse" />)}
    </div>
  </div>;
}
