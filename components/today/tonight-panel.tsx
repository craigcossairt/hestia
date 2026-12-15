import Link from "next/link";
import { Body, Card, H, Label } from "@/components/ds";
import { getViewer } from "@/lib/supabase/viewer";
import { addDays, mondayOfWeek } from "@/lib/dates";
import { findDinners, type TonightPreferences, type TonightSlot } from "@/lib/plans/tonight";
import { DinnerQueue } from "@/components/plan/dinner-queue";
import { DinnerSuggestions } from "./dinner-suggestions";
import { recipeHref } from "@/lib/plans/meal-link";
import { deriveGroceryList } from "@/lib/grocery/derive";
import { quantity, amount, portionsLabel, scaleIngredients } from "@/lib/recipes/amount";
import { freePortions, thawReminders, type Leftover } from "@/lib/plans/leftovers";

export async function TonightPanel({
  userId,
  date,
  timeZone,
  prefs,
  entry,
  nutrition,
}: {
  userId: string;
  date: string;
  timeZone: string;
  prefs: TonightPreferences;
  entry?: TonightSlot;
  nutrition: boolean;
}) {
  const { supabase } = await getViewer();
  const week = mondayOfWeek(date);
  const skip = entry?.recipe_id ? [entry.recipe_id] : [];
  const [result, leftovers, weekRows] = await Promise.all([
    findDinners(supabase, userId, date, timeZone, prefs, [], skip).catch(() => null),
    supabase.rpc("available_batches"),
    supabase
      .from("meal_plan_entries")
      .select("date")
      .eq("user_id", userId)
      .eq("slot", "dinner")
      .gte("date", week)
      .lte("date", addDays(week, 6)),
  ]);
  const dinner = entry?.status !== "skipped" ? entry?.recipes : null;
  const batches: Leftover[] = leftovers.data ?? [];
  const reminders = thawReminders(batches, date);
  const available = batches.reduce((sum, b) => sum + freePortions(b), 0);
  const cookable = !!entry && entry.status === "planned" && !entry.is_leftover_of && !entry.prepared;
  const needs =
    dinner && cookable && result
      ? deriveGroceryList({
          plan: [
            {
              recipeName: dinner.name,
              ingredients: scaleIngredients(
                entry.ingredients_json ?? [],
                entry?.batch_servings ?? dinner.servings,
                dinner.servings,
              ),
            },
          ],
          pantry: result.stock,
          overrides: new Map(),
          ...prefs,
        })
      : null;
  const missing = needs?.sections.flatMap((s) => s.items) ?? [];
  const occupied = weekRows.data?.map((r) => r.date) ?? [];
  return (
    <Card className="p-4 md:p-6 flex flex-col gap-4">
      <div className="flex flex-wrap gap-2 justify-between items-center">
        <Label accent>Tonight</Label>
        <Link href="/inventory" className="underline min-h-11 inline-flex items-center text-sm">
          Inventory
        </Link>
        <Link href={"/plan?week=" + week} className="underline min-h-11 inline-flex items-center text-sm">
          Open plan
        </Link>
      </div>
      {dinner && entry?.recipe_id ? (
        <div className="grid gap-3">
          <H size="md" as="h2">
            {dinner.name}
          </H>
          <Body dim>
            {entry.status === "logged"
              ? "Already logged"
              : entry.is_leftover_of
                ? "Planned leftovers"
                : entry.prepared
                  ? "Already cooked"
                  : (dinner.time_min ? dinner.time_min + " min · " : "") +
                    "Makes " +
                    quantity(entry.batch_servings ?? dinner.servings)}
          </Body>
          {!!missing.length && (
            <Body size="sm">
              Still needed ·{" "}
              {missing
                .slice(0, 4)
                .map((i) => amount(i) + " " + i.name)
                .join(", ")}
              {missing.length > 4 ? " + " + (missing.length - 4) + " more" : ""}
            </Body>
          )}
          {!!needs?.excluded.length && (
            <p className="text-sm text-ink-2">
              Check {needs.excluded.length} optional, usually stocked or unmeasured ingredients in the recipe.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {cookable && (
              <Link
                href={recipeHref(entry.recipe_id, entry.id, true)}
                className="kitchen-action kitchen-primary"
              >
                Cook dinner
              </Link>
            )}
            <Link href={recipeHref(entry.recipe_id, entry.id)} className="kitchen-action">
              View recipe
            </Link>
            {missing.length > 0 && (
              <Link href="/shop" className="kitchen-action">
                Shop
              </Link>
            )}
          </div>
        </div>
      ) : (
        <H size="md" as="h2">
          {entry?.status === "skipped" ? "Dinner skipped" : "What’s for dinner?"}
        </H>
      )}
      {batches.length > 0 && (
        <Link href="/inventory#leftovers" className="block text-sm min-h-11 py-2 underline">
          Review leftovers · {portionsLabel(available)} available
          {reminders.map((b) => (
            <span className="block text-accent font-medium" key={b.id}>
              Thaw reminder · {b.name} · {quantity(b.frozen_portions)} frozen
            </span>
          ))}
        </Link>
      )}
      {leftovers.error && <p className="text-sm">Couldn’t check cooked portions.</p>}
      {result && !weekRows.error ? (
        <div className="grid gap-3">
          {result.dinners.length > 0 && (
            <DinnerQueue dinners={result.dinners} {...{ week, today: date, nutrition, occupied }} />
          )}
          {result.soon.length > 0 && (
            <p className="text-sm text-ink-2">Due soon · {result.soon.map((i) => i.name).join(", ")}</p>
          )}
          <details open={!dinner && !result.dinners.length}>
            <summary className="cursor-pointer min-h-11 py-3 text-accent font-medium">
              Ideas from your recipes
            </summary>
            <DinnerSuggestions
              initial={result.ideas}
              skip={skip}
              week={week}
              full={result.dinners.length >= 4}
            />
          </details>
        </div>
      ) : (
        <p className="text-sm">
          Ideas and stock checks are unavailable.{" "}
          <Link className="underline" href="/recipes">
            Browse recipes
          </Link>
        </p>
      )}
    </Card>
  );
}
