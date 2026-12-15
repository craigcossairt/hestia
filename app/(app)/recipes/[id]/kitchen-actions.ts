"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { getViewer } from "@/lib/supabase/viewer";
import { isCalendarDate } from "@/lib/dates";
import type { CookingSlot } from "@/lib/plans/meal-link";
import { identify, resolveFlow, type Flow } from "@/lib/recipes/flow";
import { flowSchema } from "@/lib/recipes/flow-schema";
import type { Recipe } from "@/lib/types/database";
import { checkPlannedRecipe } from "@/lib/plans/check-recipe";
import { SEED_RECIPES } from "@/lib/seed/recipes";

type Outcome = { error: string } | { ok: true; revision?: string };
const stale = "The recipe changed in another window. Copy any unsaved changes and reload.";
function refresh(id: string) {
  for (const path of ["/today", "/recipes", "/plan", "/shop", "/recipes/" + id, "/recipes/" + id + "/cook"])
    revalidatePath(path);
}

async function owned(id: string, revision: string) {
  const { supabase, user } = await getViewer();
  if (!user) return null;
  const { data } = await supabase
    .from("recipes")
    .select("*")
    .eq("id", id)
    .eq("owner_id", user.id)
    .eq("revision", revision)
    .maybeSingle();
  return data ? { supabase, recipe: data as Recipe, user } : null;
}

async function update(id: string, revision: string, patch: Partial<Recipe>): Promise<Outcome> {
  const { supabase, user } = await getViewer();
  if (!user) return { error: "Sign in to edit your recipes." };
  const { data, error } = await supabase
    .from("recipes")
    .update(patch)
    .eq("id", id)
    .eq("owner_id", user.id)
    .eq("revision", revision)
    .select("revision")
    .maybeSingle();
  if (error || !data) return { error: error?.message || stale };
  refresh(id);
  return { ok: true, revision: data.revision };
}

export async function saveFlow(id: string, revision: string, input: Flow): Promise<Outcome> {
  const parsed = flowSchema.safeParse(input);
  if (!parsed.success) return { error: "Check the links, label lengths and minutes in your chart." };
  const data = await owned(id, revision);
  if (!data) return { error: stale };
  const { recipe } = data;
  const result = resolveFlow(
    parsed.data,
    identify(recipe.ingredients_json, "i"),
    identify(recipe.steps_json, "s"),
  );
  if (parsed.data.reviewed && !result.ready) return { error: result.issues.join(" ") };
  return update(id, revision, { flow_json: parsed.data });
}

export async function saveRecipeNotes(id: string, revision: string, note: string): Promise<Outcome> {
  if (typeof note !== "string" || note.length > 10000)
    return { error: "Keep notes under 10,000 characters." };
  return update(id, revision, { recipe_notes: note.trim() || null });
}

export async function adoptStarter(id: string, revision: string): Promise<Outcome> {
  const data = await owned(id, revision);
  const starter = SEED_RECIPES.find((s) => s.name === data?.recipe.name);
  if (!data || !starter || data.recipe.origin !== "seed" || data.recipe.yield_confirmed)
    return { error: stale };
  const { count, error } = await data.supabase
    .from("recipe_versions")
    .select("*", { count: "exact", head: true })
    .eq("recipe_id", id)
    .eq("user_id", data.user.id);
  if (error || count !== 0)
    return { error: "This starter has changed. Review its ingredients and yield by hand." };
  const { steps_json, ingredients_json, flow_json, servings } = starter;
  return update(id, revision, {
    steps_json,
    ingredients_json,
    flow_json,
    servings,
    yield_confirmed: true,
    nutrition_source: "estimated",
  });
}

export async function sizeBatch(
  slot: CookingSlot,
  batch: number,
  eat: number,
  cook: string,
): Promise<Outcome> {
  if (
    !slot ||
    !isCalendarDate(slot.date) ||
    !z.string().uuid().safeParse(slot.id).success ||
    !Number.isFinite(batch) ||
    batch < 0.25 ||
    batch > 100 ||
    !Number.isFinite(eat) ||
    eat < 0 ||
    eat > batch ||
    typeof cook !== "string" ||
    cook.length > 80
  )
    return { error: "Check the batch size and portions to eat." };
  const { supabase, user } = await getViewer();
  if (!user) return { error: "Sign in to edit this meal." };
  const { error } = await supabase.rpc("size_planned_batch", {
    p_recipe: slot.recipe_id,
    p_entry: slot.id,
    p_date: slot.date,
    p_slot: slot.slot,
    p_portions: batch,
    p_eat: eat,
    p_cook: cook,
  });
  if (error) return { error: error.message };
  refresh(slot.recipe_id);
  return { ok: true };
}

const newMeal = z.object({
  id: z.string().uuid(),
  date: z.string().refine(isCalendarDate),
  slot: z.enum(["breakfast", "lunch", "dinner", "dessert", "snack", "beverage"]),
  batch: z.number().min(0.25).max(100),
  eat: z.number().min(0).max(100),
  cook: z.string().trim().max(80),
});
export async function addToPlan(input: z.infer<typeof newMeal>) {
  const data = newMeal.safeParse(input);
  if (!data.success || data.data.eat > data.data.batch) return { error: "Check date, slot and portions." };
  const { id, date, slot, batch, eat, cook } = data.data;
  const { supabase, user } = await getViewer();
  if (!user) return { error: "Sign in to add a meal." };
  const warning = await checkPlannedRecipe(supabase, user.id, id);
  if (warning) return { error: warning };
  const { data: row, error } = await supabase
    .from("meal_plan_entries")
    .insert({
      user_id: user.id,
      recipe_id: id,
      date,
      slot,
      batch_servings: batch,
      portions_today: eat,
      cook_label: cook || null,
    })
    .select("id")
    .single();
  if (error)
    return {
      error: error.code === "23505" ? "That meal is already planned. Choose another time." : error.message,
    };
  refresh(id);
  return { planId: row.id as string };
}

export async function getRevision(recipeId: string, revision: string) {
  const { user, supabase } = await getViewer();
  if (!user) return null;
  const { data } = await supabase
    .from("recipe_versions")
    .select("snapshot")
    .eq("user_id", user.id)
    .eq("recipe_id", recipeId)
    .eq("revision", revision)
    .maybeSingle();
  return (data?.snapshot as Recipe | undefined) ?? null;
}
export async function restoreRevision(recipeId: string, revision: string, from: string) {
  const snapshot = await getRevision(recipeId, from);
  if (!snapshot) return { error: "That version couldn’t be loaded." };
  // Keep the original scan, provenance and current image attached. A restore
  // records a new revision, leaving the previous one available for undo.
  const {
    name,
    ingredients_json,
    steps_json,
    flow_json,
    servings,
    yield_confirmed,
    prep_min,
    cook_min,
    time_min,
    protein,
    kcal,
    carbs,
    fat,
    nutrition_source,
    tags,
    tips_json,
    recipe_notes,
  } = snapshot;
  return update(recipeId, revision, {
    name,
    ingredients_json,
    steps_json,
    flow_json,
    servings,
    yield_confirmed,
    prep_min,
    cook_min,
    time_min,
    protein,
    kcal,
    carbs,
    fat,
    nutrition_source,
    tags,
    tips_json,
    recipe_notes,
  });
}
