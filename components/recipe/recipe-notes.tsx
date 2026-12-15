"use client";
import { useState, useTransition } from "react";
import { CalendarClock } from "lucide-react";
import { saveRecipeNotes } from "@/app/(app)/recipes/[id]/kitchen-actions";
import type { Recipe } from "@/lib/types/database";
import type { CookHistory } from "@/lib/recipes/cooking-session";

export function RecipeNotes({
  recipe,
  history,
  owned,
  timezone,
}: {
  recipe: Recipe;
  history: CookHistory[];
  owned: boolean;
  timezone: string;
}) {
  const [note, setNote] = useState(recipe.recipe_notes ?? "");
  const [status, setStatus] = useState("");
  const [busy, start] = useTransition();
  return (
    <details className="kitchen-details">
      <summary>
        <CalendarClock size={18} /> Notes and cooking history
      </summary>
      {owned && (
        <div className="grid gap-2 my-3">
          <label>
            My recipe notes
            <textarea
              className="w-full mt-2 kitchen-field"
              rows={4}
              value={note}
              maxLength={10000}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <div className="flex items-center gap-2">
            <button
              className="kitchen-action"
              disabled={busy}
              onClick={() =>
                start(async () => {
                  try {
                    const result = await saveRecipeNotes(recipe.id, recipe.revision, note);
                    setStatus("error" in result ? result.error : "Notes saved.");
                  } catch {
                    setStatus("Couldn’t save notes. Try again.");
                  }
                })
              }
            >
              Save notes
            </button>
            <span role="status">{status}</span>
          </div>
        </div>
      )}
      {history.length ? (
        <ol>
          {history.map((batch) => (
            <li className="py-3 border-t border-ink-l" key={batch.id}>
              <b>{new Date(batch.cooked_at).toLocaleDateString("en-US", { timeZone: timezone })}</b>
              {batch.cook_label ? " · " + batch.cook_label : ""} · {batch.portions_cooked} made ·{" "}
              {batch.remaining_portions} left
              {batch.make_again != null && (batch.make_again ? " · Make again" : " · Skip next time")}
              {batch.cook_note && (
                <>
                  <p className="whitespace-pre-wrap">{batch.cook_note}</p>
                  {owned && (
                    <button
                      className="underline min-h-11"
                      onClick={() => {
                        setNote([note, batch.cook_note].filter(Boolean).join("\n"));
                        setStatus("Review and save the updated notes above.");
                      }}
                    >
                      Add to recipe notes
                    </button>
                  )}
                </>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p>No cooking recorded yet.</p>
      )}
    </details>
  );
}
