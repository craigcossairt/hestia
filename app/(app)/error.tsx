"use client";

import Link from "next/link";
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <div className="px-6 py-12 max-w-xl mx-auto flex flex-col gap-4" role="alert">
    <h1 className="text-2xl font-semibold">We could not load this page</h1>
    <p>Your saved information is still there. Check your connection and try again.</p>
    <button className="rounded-thumb bg-ink text-paper p-3" onClick={reset}>Try again</button>
    <Link className="underline" href="/today">Back to today</Link>
    <a className="underline" href="/offline-shopping.html">Open saved shopping list</a>
  </div>;
}
