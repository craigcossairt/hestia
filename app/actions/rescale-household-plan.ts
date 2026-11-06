"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import {
  alreadyScaledFor,
  decideRecipeWrite,
  describeResize,
  parseHouseholdChange,
  rescaleRecipeBatch,
  tagsForScaledClone,
  withHouseholdSizeTag,
  type HouseholdChange,
} from "@/lib/plans/household-rescale";

export interface ResizePlanResult {
  ok: true;
  summary: string;
  householdSize: number;
  previousSize: number;
  recipesScaled: number;
  mealsKept: number;
  memberName: string;
  kind: HouseholdChange["kind"];
}

type RecipeRow = {
  id: string;
  owner_id: string | null;
  name: string;
  photo_url: string | null;
  source_url: string | null;
  source_image_url: string | null;
  ingredients_json: Array<{ qty: number }> | null;
  steps_json: unknown;
  kcal: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  time_min: number | null;
  prep_min: number | null;
  cook_min: number | null;
  servings: number | null;
  tags: string[] | null;
  family_notes_json: unknown;
  tips_json: unknown;
};

// Resizes upcoming planned recipes after a household member is added or
// removed. Meal rows stay where they are. The reason string is the one
// stored on the plan-stale hint; sizes are read from the profile, not from
// the client, so a caller cannot pick an arbitrary scale factor.
export async function rescaleUpcomingPlan(
  reason: string,
): Promise<ResizePlanResult | { error: string }> {
  const change = parseHouseholdChange(reason);
  if (!change) {
    return { error: "That note is not a household size change." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Sign in to update the plan." };

  const { data: profile } = await supabase
    .from("profiles")
    .select("family_json")
    .eq("id", user.id)
    .maybeSingle();
  const family = (
    (profile as { family_json?: Array<{ name?: string }> | null } | null)
      ?.family_json ?? []
  ).filter((member) => member?.name && member.name.trim().length > 0);
  const householdSize = 1 + family.length;
  const previousSize =
    change.kind === "removed"
      ? householdSize + 1
      : Math.max(1, householdSize - 1);

  const today = new Date().toISOString().slice(0, 10);
  const { data: entryRows, error: entryErr } = await supabase
    .from("meal_plan_entries")
    .select("id, recipe_id")
    .eq("user_id", user.id)
    .eq("status", "planned")
    .gte("date", today);
  if (entryErr) return { error: entryErr.message };

  const upcoming = (entryRows ?? []).filter(
    (entry): entry is { id: string; recipe_id: string } =>
      typeof entry.recipe_id === "string" && entry.recipe_id.length > 0,
  );
  const mealsKept = upcoming.length;
  if (mealsKept === 0 || previousSize === householdSize) {
    return {
      ok: true,
      summary: describeResize({
        mealsKept,
        recipesScaled: 0,
        householdSize,
      }),
      householdSize,
      previousSize,
      recipesScaled: 0,
      mealsKept,
      memberName: change.name,
      kind: change.kind,
    };
  }

  const recipeIds = [...new Set(upcoming.map((entry) => entry.recipe_id))];
  const [{ data: useRows, error: useErr }, { data: recipeRows, error: recipeErr }] =
    await Promise.all([
      supabase
        .from("meal_plan_entries")
        .select("id, recipe_id, date, status")
        .eq("user_id", user.id)
        .in("recipe_id", recipeIds),
      supabase
        .from("recipes")
        .select(
          "id, owner_id, name, photo_url, source_url, source_image_url, ingredients_json, steps_json, kcal, protein, carbs, fat, time_min, prep_min, cook_min, servings, tags, family_notes_json, tips_json",
        )
        .in("id", recipeIds),
    ]);
  if (useErr) return { error: useErr.message };
  if (recipeErr) return { error: recipeErr.message };

  const upcomingIds = new Set(upcoming.map((entry) => entry.id));
  const outsideByRecipe = new Set<string>();
  for (const row of useRows ?? []) {
    if (!row.recipe_id || upcomingIds.has(row.id)) continue;
    outsideByRecipe.add(row.recipe_id as string);
  }

  let recipesScaled = 0;
  for (const recipe of (recipeRows ?? []) as RecipeRow[]) {
    if (alreadyScaledFor(recipe.tags, householdSize)) continue;
    const batch = rescaleRecipeBatch({
      servings: recipe.servings ?? 1,
      ingredients: recipe.ingredients_json ?? [],
      familyNotes: recipe.family_notes_json,
      previousSize,
      nextSize: householdSize,
      removedMemberName: change.kind === "removed" ? change.name : null,
    });
    if (!batch.changed) continue;

    const write = decideRecipeWrite({
      ownerId: recipe.owner_id,
      userId: user.id,
      usedOutsideUpcoming: outsideByRecipe.has(recipe.id),
    });

    if (write === "update") {
      const { error } = await supabase
        .from("recipes")
        .update({
          servings: batch.servings,
          ingredients_json: batch.ingredients,
          family_notes_json: batch.familyNotes ?? [],
          tags: withHouseholdSizeTag(recipe.tags, householdSize),
        })
        .eq("id", recipe.id)
        .eq("owner_id", user.id);
      if (error) return { error: error.message };
      recipesScaled++;
      continue;
    }

    const { data: inserted, error: insertErr } = await supabase
      .from("recipes")
      .insert({
        owner_id: user.id,
        name: recipe.name,
        photo_url: recipe.photo_url,
        source_url: recipe.source_url,
        source_image_url: recipe.source_image_url,
        ingredients_json: batch.ingredients,
        steps_json: recipe.steps_json ?? [],
        kcal: recipe.kcal,
        protein: recipe.protein,
        carbs: recipe.carbs,
        fat: recipe.fat,
        time_min: recipe.time_min,
        prep_min: recipe.prep_min,
        cook_min: recipe.cook_min,
        servings: batch.servings,
        tags: tagsForScaledClone(recipe.tags, householdSize),
        family_notes_json: batch.familyNotes ?? [],
        tips_json: recipe.tips_json ?? [],
      })
      .select("id")
      .single();
    if (insertErr || !inserted) {
      return { error: insertErr?.message ?? "Could not copy a recipe to resize it." };
    }

    const entryIds = upcoming
      .filter((entry) => entry.recipe_id === recipe.id)
      .map((entry) => entry.id);
    const { error: repointErr } = await supabase
      .from("meal_plan_entries")
      .update({ recipe_id: inserted.id })
      .eq("user_id", user.id)
      .in("id", entryIds);
    if (repointErr) return { error: repointErr.message };
    recipesScaled++;
  }

  revalidatePath("/plan");
  revalidatePath("/today");
  revalidatePath("/shop");
  revalidatePath("/recipes");

  return {
    ok: true,
    summary: describeResize({ mealsKept, recipesScaled, householdSize }),
    householdSize,
    previousSize,
    recipesScaled,
    mealsKept,
    memberName: change.name,
    kind: change.kind,
  };
}
