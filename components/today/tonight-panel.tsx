import Link from "next/link";
import { Body, Card, H, Label } from "@/components/ds";
import { createClient } from "@/lib/supabase/server";
import { addDays, dateInTimeZone } from "@/lib/dates";
import { deriveGroceryList } from "@/lib/grocery/derive";
import type { Ingredient } from "@/lib/types/database";

interface DinnerRecipe { id: string; name: string; time_min: number | null; ingredients_json: Ingredient[]; }

export async function TonightPanel({ userId, date, timeZone }: { userId: string; date: string; timeZone: string }) {
  const supabase = await createClient();
  const [dinnerResult, pantryResult] = await Promise.all([
    supabase.from("meal_plan_entries").select("id, status, is_leftover_of, recipes:recipe_id(id, name, time_min, ingredients_json)")
      .eq("user_id", userId).eq("date", date).eq("slot", "dinner").neq("status", "skipped").maybeSingle(),
    supabase.from("pantry_items").select("name, qty, unit, expires_at").eq("user_id", userId).gt("qty", 0),
  ]);
  if (dinnerResult.error || pantryResult.error) return (
    <Card className="p-5"><Body>Tonight&apos;s suggestions are temporarily unavailable. Your plan is still available.</Body><Link href="/plan" className="underline">Open plan</Link></Card>
  );
  const dinner = dinnerResult.data?.recipes as unknown as DinnerRecipe | null;
  const pantry = pantryResult.data ?? [];
  const sourceEntryId = dinnerResult.data?.is_leftover_of ?? dinnerResult.data?.id;
  const { data: batch } = sourceEntryId ? await supabase.from("cooking_batches").select("remaining_portions")
    .eq("user_id", userId).eq("plan_entry_id", sourceEntryId).maybeSingle() : { data: null };
  const alreadyCooked = Boolean(batch);
  const isLeftover = Boolean(dinnerResult.data?.is_leftover_of);
  const alreadyLogged = dinnerResult.data?.status === "logged";
  const useSoon = pantry.filter((item) => item.expires_at && dateInTimeZone(item.expires_at, timeZone) >= date && dateInTimeZone(item.expires_at, timeZone) <= addDays(date, 4))
    .sort((a, b) => String(a.expires_at).localeCompare(String(b.expires_at))).slice(0, 3);
  const missing = dinner && !isLeftover && !alreadyCooked && !alreadyLogged
    ? deriveGroceryList({ plan: [{ recipeName: dinner.name, ingredients: dinner.ingredients_json ?? [] }], pantry, overrides: new Map() }).sections.flatMap((section) => section.items)
    : [];
  // A library search is explicit and lets the household review the recipe's constraints.
  // Avoid presenting an unverified recipe match as allergy-safe or fully in stock.
  return (
    <Card className="p-5 md:p-6 flex flex-col gap-4">
      <Label accent>Tonight</Label>
      {dinner ? <>
        <div><H size="md">{dinner.name}</H>
          <Body size="sm" dim>{isLeftover ? "Leftover meal planned" : alreadyCooked ? "Already cooked" : dinner.time_min ? dinner.time_min + " minutes" : "Dinner is planned"}
            {dinnerResult.data?.status === "logged" ? " ? already logged" : ""}</Body>
        </div>
        {batch && <Body size="sm">{batch.remaining_portions} cooked portions remaining. Use Mark eaten below to log your meal.</Body>}
        {missing.length > 0 && <Body size="sm">Still needed: {missing.slice(0, 5).map((item) => item.name).join(", ")}{missing.length > 5 ? " and " + (missing.length - 5) + " more" : ""}.</Body>}
        <div className="flex flex-wrap gap-4">
          <Link className="text-accent underline font-medium" href={"/recipes/" + dinner.id + (alreadyCooked || isLeftover || alreadyLogged ? "" : "/cook?plan=" + dinnerResult.data?.id)}>{alreadyCooked || isLeftover || alreadyLogged ? "View recipe" : "Cook dinner"}</Link>
          <Link className="underline" href="/shop">Open shopping list</Link>
        </div>
      </> : <>
        <Body>No dinner planned yet. Pick a recipe or build your week.</Body>
        <Link href="/plan" className="text-accent underline">Plan dinner</Link>
      </>}
      {useSoon.length > 0 && <div className="border-t border-ink-l pt-3 flex flex-col gap-2">
        <Label>Use soon</Label>
        <Body size="sm">{useSoon.map((item) => item.name).join(", ")} are coming up on their recorded expiry dates.</Body>
        <Link href={"/recipes?ingredient=" + encodeURIComponent(useSoon[0].name)} className="text-sm text-accent underline">Find an alternative using {useSoon[0].name}</Link>
      </div>}
    </Card>
  );
}
