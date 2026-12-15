"use client";
import Link from "next/link";
import { SkipMealButton } from "@/components/today/skip-meal-button";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { logPlannedMeal } from "@/app/(app)/today/log-actions";
import { recipeHref, type CookingSlot, type cookingContext } from "@/lib/plans/meal-link";
import { quantity, portionsLabel } from "@/lib/recipes/amount";

export function mealDay(slot: CookingSlot) {
  return (
    new Intl.DateTimeFormat("en-US", {
      timeZone: "UTC",
      weekday: "short",
      month: "short",
      day: "numeric",
    }).format(new Date(slot.date + "T12:00:00Z")) +
    " · " +
    slot.slot
  );
}
export function MealContext({
  context,
  id,
  unplanned,
  onUnplanned,
}: {
  context: ReturnType<typeof cookingContext>;
  id: string;
  unplanned: boolean;
  onUnplanned: () => void;
}) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [amount, setAmount] = useState(
    String(context.state === "leftover" ? context.target.servings_used : 1),
  );
  const [pending, start] = useTransition();
  if (context.state === "planned") {
    const t = context.target;
    return t.portions_today != null && t.batch_servings != null ? (
      <p className="text-ink-2 text-sm">
        {quantity(t.portions_today)} to eat · {quantity(t.batch_servings - t.portions_today)} to save
        {t.cook_label ? " · " + t.cook_label : ""}
      </p>
    ) : null;
  }
  if (context.state === "choose") {
    if (!context.choices.length || unplanned) return null;
    return (
      <section className="kitchen-note">
        <strong>Which meal are you cooking?</strong>
        <div className="flex flex-wrap items-center gap-2 mt-2">
          {context.choices.map((t) => (
            <Link key={t.id} className="kitchen-action" href={recipeHref(id, t.id, true)}>
              {mealDay(t)}
              {t.batch_servings ? " · " + portionsLabel(t.batch_servings) : ""}
            </Link>
          ))}
          <button className="kitchen-action" onClick={onUnplanned}>
            Unplanned batch
          </button>
        </div>
      </section>
    );
  }
  const slot = context.target;
  const reserved = slot?.reserved_elsewhere ?? 0;
  const available =
    slot?.remaining != null ? Math.max(0, slot.remaining - (slot.frozen ?? 0) - reserved) : null;
  return (
    <section className="kitchen-note">
      <strong>
        {context.state === "unavailable"
          ? "This meal moved or changed recipes."
          : context.state === "skipped"
            ? "This meal was skipped."
            : context.state === "leftover"
              ? slot?.status === "logged"
                ? "Leftover meal · logged"
                : "Leftover meal"
              : slot?.remaining != null
                ? "Already cooked"
                : "Already logged"}
      </strong>
      {slot && (
        <p>
          {mealDay(slot)}
          {available != null
            ? " · " +
              portionsLabel(available) +
              " available" +
              (reserved ? " · " + quantity(reserved) + " reserved elsewhere" : "") +
              (slot.frozen ? " · " + quantity(slot.frozen) + " frozen" : "")
            : context.state === "leftover"
              ? " · Record the original batch first."
              : ""}
        </p>
      )}
      {slot?.status === "skipped" && (
        <SkipMealButton id={slot.id} recipeId={id} slot={slot.slot} date={slot.date} skipped />
      )}
      {slot?.status === "planned" && available != null && available > 0 && (
        <div className="flex flex-wrap gap-2 items-center py-2">
          <label>
            Portions{" "}
            <input
              className="kitchen-field w-20"
              type="number"
              min={0.25}
              step={0.25}
              max={available}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          <button
            className="kitchen-action kitchen-primary"
            disabled={pending || Number(amount) <= 0 || Number(amount) > available}
            onClick={() =>
              start(async () => {
                try {
                  const result = await logPlannedMeal(
                    { id: slot.id, recipeId: id, date: slot.date, slot: slot.slot },
                    Number(amount),
                  );
                  if (result.error) setError(result.error);
                  else router.refresh();
                } catch {
                  setError("Couldn’t confirm the log. Refresh before trying again.");
                }
              })
            }
          >
            Mark eaten
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3 my-2">
        <Link className="underline" href={slot ? "/plan?week=" + slot.date : "/plan"}>
          View plan
        </Link>
        <Link className="underline" href={recipeHref(id) + "?unplanned=1"}>
          Start a separate batch
        </Link>
      </div>
    </section>
  );
}
