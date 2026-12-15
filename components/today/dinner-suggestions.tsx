"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { recipeHref } from "@/lib/plans/meal-link";
import type { Suggestion } from "@/lib/plans/suggest";
import { suggestDinner } from "@/app/(app)/today/suggestions";
import { changeDinner } from "@/app/(app)/plan/actions";
import { checkLabel } from "@/lib/recipes/diners";

export function DinnerSuggestions({
  initial,
  skip,
  week,
  full,
}: {
  initial: Suggestion[];
  skip: string[];
  week: string;
  full: boolean;
}) {
  const [text, setText] = useState("");
  const [found, setFound] = useState<Suggestion[] | null>(null);
  const [message, setMessage] = useState("");
  const [busy, start] = useTransition();
  function search() {
    setMessage("");
    start(async () => {
      try {
        const result = await suggestDinner(text, skip);
        if (result.error) setMessage(result.error);
        else setFound(result.ideas ?? []);
      } catch {
        setMessage("Couldn’t look up dinner ideas. Try again.");
      }
    });
  }
  const list = found ?? initial;
  return (
    <div className="grid gap-3">
      <form
        className="flex items-end flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          search();
        }}
      >
        <label className="flex-1 min-w-36 text-sm">
          What do you want to use?
          <input
            type="search"
            maxLength={300}
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="kitchen-field w-full mt-1"
            placeholder="Spinach, rice, lemon…"
          />
        </label>
        <button disabled={busy} className="kitchen-action">
          Find ideas
        </button>
        {found && (
          <button
            type="button"
            disabled={busy}
            className="min-h-11 underline text-sm"
            onClick={() => {
              setFound(null);
              setText("");
              setMessage("");
            }}
          >
            Reset
          </button>
        )}
      </form>
      {list.map((idea) => (
        <div
          key={idea.id}
          className="flex gap-x-4 items-center justify-between flex-wrap border-t border-ink-l pt-2"
        >
          <Link href={recipeHref(idea.id)} className="flex flex-col py-1 flex-1 min-w-40">
            <span className="font-medium hover:underline">{idea.name}</span>
            <span className="text-ink-2 text-sm mt-1">{idea.reasons.join(" · ")}</span>
          </Link>
          {!full && (
            <button
              className="text-accent text-sm font-medium min-h-11"
              disabled={busy}
              onClick={() =>
                start(async () => {
                  try {
                    const r = await changeDinner({
                      action: "choose",
                      id: crypto.randomUUID(),
                      week,
                      recipe: idea.id,
                    });
                    if (!r.error) setFound(list.filter((i) => i.id !== idea.id));
                    setMessage(r.error || "Added " + idea.name + " to flexible dinners.");
                  } catch {
                    setMessage("Couldn’t confirm the change. Check your plan.");
                  }
                })
              }
            >
              Add to week
            </button>
          )}
        </div>
      ))}
      {!list.length ? (
        <p className="text-sm text-ink-2">
          No more matches in these dinner ideas.{" "}
          <Link className="underline" href="/recipes">
            Browse all recipes
          </Link>
        </p>
      ) : (
        <p className="text-sm text-ink-3">{checkLabel}</p>
      )}
      <p role="status" className="text-sm">
        {busy ? "Working…" : message}
      </p>
    </div>
  );
}
