"use client";
import Link from "next/link";
import { Pin, Download, Timer } from "lucide-react";
import { useSessions } from "@/lib/recipes/use-session";
import { keyFor, resumeLink } from "@/lib/recipes/cooking-session";

export function SessionShelf({ ownerId }: { ownerId: string }) {
  const all = useSessions(ownerId);
  const offline = all.filter((s) => s.keep).length;
  const live = all.filter(
    (s) => s.pending || s.awaitingReview || s.pinned || s.timers.length || s.done.length || s.checked.length,
  );
  if (!live.length && !offline) return null;
  return (
    <section className="py-2 border-y border-ink-l">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h2 className="font-display text-xl">On this device</h2>
        {!!offline && (
          <a
            href="/offline-cook.html"
            className="flex items-center gap-2 min-h-11 text-accent text-sm underline"
          >
            <Download size={16} /> Saved offline · {offline}
          </a>
        )}
      </div>
      {live.length > 0 && (
        <div className="flex flex-wrap gap-3 py-2">
          {live.map((s) => (
            <Link key={keyFor(s)} href={resumeLink(s)} className="kitchen-action min-w-0 break-words">
              {s.pinned ? <Pin size={17} /> : s.timers.length ? <Timer size={17} /> : null}
              <span>
                {s.recipe.name} · {s.pending ? "Retry save" : s.awaitingReview ? "Review cook" : "Resume"}
                {s.slot ? " · " + s.slot.date + " " + s.slot.slot : ""}
              </span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
