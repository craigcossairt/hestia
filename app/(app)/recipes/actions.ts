"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { z } from "zod";
import { captureSchema, webUrl } from "@/lib/recipes/capture-schema";
import { MAX_PHOTO_BYTES } from "@/lib/recipes/photo";
import { formatMacroRefineError, refineRecipeMacrosDetailed } from "@/lib/nutrition/recipe-macros";

async function getUserOrRedirect() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  return { supabase, user };
}

export async function setSavedRecipe(recipeId: string, saved: boolean) {
  const { supabase, user } = await getUserOrRedirect();
  const table = supabase.from("saved_recipes");
  const { error } = saved
    ? await table.upsert(
        { user_id: user.id, recipe_id: recipeId },
        { onConflict: "user_id,recipe_id", ignoreDuplicates: true },
      )
    : await table.delete().eq("user_id", user.id).eq("recipe_id", recipeId);
  if (error) return { error: "Couldn’t update this bookmark. Try again." };
  revalidatePath("/recipes");
  revalidatePath(`/recipes/${recipeId}`);
  return { ok: true };
}

export async function rateRecipe(recipeId: string, rating: number) {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { error: "Invalid rating" };
  const { supabase, user } = await getUserOrRedirect();
  const { error } = await supabase.from("recipe_ratings").upsert(
    {
      user_id: user.id,
      recipe_id: recipeId,
      rating,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id,recipe_id" },
  );
  if (error) return { error: "Couldn’t save this rating. Try again." };
  revalidatePath(`/recipes/${recipeId}`);
  revalidatePath("/recipes");
  return { ok: true };
}

export async function deleteRecipe(recipeId: string, revision: string) {
  const { supabase, user } = await getUserOrRedirect();
  const { data, error } = await supabase
    .from("recipes")
    .delete()
    .eq("id", recipeId)
    .eq("owner_id", user.id)
    .eq("revision", revision)
    .select("id")
    .maybeSingle();
  if (error || !data)
    return { error: "Couldn’t delete this recipe. Check the latest version before trying again." };
  for (const path of ["/recipes", "/plan", "/shop", "/today", "/inventory"]) revalidatePath(path);
  redirect("/recipes");
}

const editSchema = captureSchema
  .pick({
    name: true,
    time_min: true,
    prep_min: true,
    cook_min: true,
    kcal: true,
    protein: true,
    carbs: true,
    fat: true,
    nutrition_source: true,
    ingredients: true,
    steps: true,
    tags: true,
    tips: true,
  })
  .extend({
    revision: z.string().uuid(),
    photo_url: webUrl.nullable().optional(),
    servings: z.number().int().min(1).max(100),
    yield_confirmed: z.boolean(),
  });
export type RecipePatch = z.infer<typeof editSchema>;

export async function updateRecipe(recipeId: string, patch: RecipePatch) {
  const { supabase, user } = await getUserOrRedirect();
  const checked = editSchema.safeParse(patch);
  if (!checked.success)
    return {
      error: "Check " + checked.error.issues[0].path.join(" ") + ". " + checked.error.issues[0].message,
    };
  const { revision, ingredients, steps, tips, ...fields } = checked.data;
  if (
    !fields.name.trim() ||
    !steps.length ||
    steps.some((s) => !s.text.trim()) ||
    !ingredients.length ||
    ingredients.some((i) => !i.name.trim())
  )
    return { error: "Finish the title, ingredient names and steps before saving." };
  if ([fields.kcal, fields.protein, fields.carbs, fields.fat].every((n) => n === null))
    fields.nutrition_source = "unknown";
  const { error, data } = await supabase
    .from("recipes")
    .update({
      ...fields,
      name: fields.name.trim(),
      ingredients_json: ingredients,
      steps_json: steps,
      tips_json: tips ?? [],
    })
    .eq("id", recipeId)
    .eq("owner_id", user.id)
    .eq("revision", revision)
    .select("id")
    .maybeSingle();
  if (error) return { error: error.message };
  if (!data)
    return {
      error:
        "The recipe changed while you were editing. Keep your edits here and open the latest version in a new tab.",
    };
  revalidatePath("/recipes", "layout");
  return { ok: true };
}

export async function setStepPhoto(args: {
  recipeId: string;
  revision: string;
  stepId: string;
  base64: string | null;
}) {
  const { supabase } = await getUserOrRedirect();
  if (
    args.base64 !== null &&
    (args.base64.length > (MAX_PHOTO_BYTES * 4) / 3 || !/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(args.base64))
  ) {
    return { error: "Choose a smaller JPEG and try again." };
  }
  const { data, error } = await supabase.rpc("set_step_photo", {
    p_recipe: args.recipeId,
    p_revision: args.revision,
    p_step: args.stepId,
    p_jpeg: args.base64 === null ? null : "data:image/jpeg;base64," + args.base64,
  });
  if (error) return { error: "Couldn’t change that photo. Check the latest saved recipe and try again." };
  revalidatePath("/recipes/" + args.recipeId, "layout");
  return { url: data as string | null };
}

// Photo-only updates keep the active cooking revision intact. An upload
// replaces the private image and links it to the recipe atomically.
export async function uploadRecipePhoto(args: { recipeId: string; base64: string; contentType: string }) {
  const { supabase } = await getUserOrRedirect();
  if (
    args.contentType !== "image/jpeg" ||
    args.base64.length > (MAX_PHOTO_BYTES * 4) / 3 ||
    !/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(args.base64)
  ) {
    return { error: "Choose a smaller JPEG and try again." };
  }
  const { data, error } = await supabase.rpc("attach_recipe_dish", {
    p_recipe: args.recipeId,
    p_jpeg: "data:image/jpeg;base64," + args.base64,
  });
  if (error || !data)
    return { error: "Couldn’t attach the photo. Check that you own this recipe and try again." };
  revalidatePath("/recipes", "layout");
  return { ok: true, url: data as string };
}

export async function recalculateRecipeMacros(
  recipeId: string,
  data: {
    ingredients: NonNullable<RecipePatch["ingredients"]>;
    servings: number;
  },
) {
  const { supabase, user } = await getUserOrRedirect();

  const { data: existing } = await supabase
    .from("recipes")
    .select("owner_id")
    .eq("id", recipeId)
    .maybeSingle();
  if (!existing) return { error: "Recipe not found." };
  if (existing.owner_id !== user.id) {
    return { error: "You can't edit a recipe you don't own." };
  }

  const result = await refineRecipeMacrosDetailed({
    ingredients: data.ingredients,
    servings: data.servings,
  });
  if (!result.ok) {
    return { error: formatMacroRefineError(result) };
  }
  // The cook can compare the estimate and discard it until Save.
  const refined = result.macros;
  return {
    ok: true,
    kcal: refined.kcal,
    protein: refined.protein,
    carbs: refined.carbs,
    fat: refined.fat,
    coverage: refined.coverage,
  };
}
