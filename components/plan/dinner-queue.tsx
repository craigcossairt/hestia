"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { Plus } from "lucide-react";
import { DialogLoading } from "@/components/ds/dialog-loading";
import { changeDinner, type DinnerChange } from "@/app/(app)/plan/actions";
import { availableDinners, type Dinner } from "@/lib/plans/dinners";
import { recipeHref } from "@/lib/plans/meal-link";
import { portionsLabel } from "@/lib/recipes/amount";

const RecipePicker = dynamic(() => import("./recipe-picker").then((m) => m.RecipePicker), {
  loading: DialogLoading,
});
type Props = { dinners: Dinner[]; week: string; today: string; occupied: string[]; nutrition: boolean };
export function DinnerQueue({ dinners, week, today, occupied, nutrition }: Props) {
  const [pick, setPick] = useState<string | null>(null);
  const open = availableDinners(week, today, occupied);
  const [message, setMessage] = useState("");
  const [busy, start] = useTransition();
  function change(input: DinnerChange) {
    start(async () => {
      try {
        const r = await changeDinner(input);
        const messages = {
          schedule: "Dinner scheduled.",
          settings: "Updated portions and shopping.",
          carry: "Moved to next week.",
          remove: "Dinner removed.",
          choose: "Dinner added.",
        };
        setMessage(r.error || messages[input.action]);
      } catch {
        setMessage("Couldn’t confirm that change. Refresh your plan.");
      }
    });
  }
  return (
    <section className="grid grid-cols-1 min-w-0 [overflow-wrap:anywhere] gap-2 border-y border-ink-l py-4">
      <div className="flex gap-3 items-center justify-between flex-wrap">
        <h2 className="font-display text-2xl min-w-0">
          Flexible dinners <span className="text-ink-3 font-sans text-sm">{dinners.length} of 4</span>
        </h2>
        {dinners.length < 4 && (
          <button className="kitchen-action" disabled={busy} onClick={() => setPick(crypto.randomUUID())}>
            <Plus size={16} />
            Choose dinner
          </button>
        )}
      </div>
      <p className="text-ink-2 text-sm">
        Choose up to four meals and pick the days later. Scheduled dinners always count toward shopping until
        cooked or skipped.
      </p>
      {dinners.map((dinner) => (
        <Choice
          key={[dinner.id, dinner.batch_servings, dinner.include_in_shop, open[0]].join("/")}
          {...{ dinner, open, today, week, busy, change }}
        />
      ))}
      <p className="text-sm" role="status">
        {message}
      </p>
      {pick && (
        <RecipePicker
          open
          nutrition={nutrition}
          date={week}
          slot="dinner"
          onClose={() => setPick(null)}
          onSelect={(recipe) => changeDinner({ action: "choose", week, id: pick, recipe })}
        />
      )}
    </section>
  );
}
function Choice({
  dinner,
  open,
  today,
  week,
  busy,
  change,
}: {
  dinner: Dinner;
  open: string[];
  today: string;
  week: string;
  busy: boolean;
  change: (input: DinnerChange) => void;
}) {
  const [portions, setPortions] = useState(String(dinner.batch_servings));
  const [shop, setShop] = useState(dinner.include_in_shop);
  const [day, setDay] = useState(open[0]);
  const dirty = Number(portions) !== dinner.batch_servings || shop !== dinner.include_in_shop;
  const selected = open.includes(day) ? day : open[0];
  const id = dinner.id;
  return (
    <fieldset disabled={busy} className="grid gap-2 py-3 border-t border-ink-l min-w-0">
      <div className="flex justify-between gap-x-4 gap-y-1 items-center flex-wrap">
        <div className="min-w-0">
          <Link
            href={recipeHref(dinner.recipe_id)}
            className="inline-block py-1 text-lg font-medium hover:underline break-words"
          >
            {dinner.recipes?.name || "Dinner"}
          </Link>
          <p className="text-ink-3 text-sm">
            {dinner.recipes?.time_min ? dinner.recipes.time_min + " min · " : ""}
            {portionsLabel(dinner.batch_servings)} ·{" "}
            {dinner.include_in_shop ? "On shopping list" : "Off shopping list"}
          </p>
        </div>
        {open.length ? (
          <div className="flex flex-wrap gap-2 items-center">
            <select
              className="kitchen-field"
              aria-label={"Day for " + dinner.recipes?.name}
              value={selected}
              onChange={(e) => setDay(e.target.value)}
            >
              {open.map((date) => (
                <option key={date} value={date}>
                  {date === today
                    ? "Tonight"
                    : new Date(date + "T12:00:00Z").toLocaleDateString("en-US", {
                        weekday: "short",
                        day: "numeric",
                        month: "short",
                        timeZone: "UTC",
                      })}
                </option>
              ))}
            </select>
            <button
              className="kitchen-action"
              disabled={dirty}
              onClick={() => change({ id, week, action: "schedule", day: selected })}
            >
              Schedule
            </button>
          </div>
        ) : (
          <span className="text-sm">No open dinner slots</span>
        )}
      </div>
      <details className="text-sm">
        <summary className="min-h-10 py-2 cursor-pointer text-accent">
          Portions, shopping &amp; next week
        </summary>
        <div className="flex gap-3 items-center flex-wrap">
          <label>
            Portions{" "}
            <input
              type="number"
              step="any"
              min=".25"
              max="100"
              className="kitchen-field w-22"
              value={portions}
              onChange={(e) => setPortions(e.target.value)}
            />
          </label>
          <label className="flex min-h-11 gap-2 items-center">
            <input type="checkbox" checked={shop} onChange={(e) => setShop(e.target.checked)} />
            Include in Shop
          </label>
          <button
            className="kitchen-action kitchen-primary"
            disabled={!dirty}
            onClick={() => change({ id, week, action: "settings", batch: Number(portions), shop })}
          >
            Save
          </button>
          <button
            className="kitchen-action"
            disabled={dirty}
            onClick={() => change({ id, week, action: "carry" })}
          >
            Move to next week
          </button>
          <button
            className="min-h-11 text-danger"
            onClick={() => {
              if (window.confirm("Remove this flexible dinner from the week and shopping list?"))
                change({ id, week, action: "remove" });
            }}
          >
            Remove
          </button>
        </div>
      </details>
      {dirty && <span className="text-sm">Save the changes before scheduling or moving.</span>}
    </fieldset>
  );
}
