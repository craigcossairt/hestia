"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { SEED_RECIPES } from "@/lib/seed/recipes";

// Bulk-insert the curated starter library as user-owned recipes (RLS prevents
// us from writing seed-library rows as a normal user). Auto-saves all of them.
export async function loadStarterRecipes() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: existing, error: checkError } = await supabase
    .from("recipes")
    .select("name")
    .eq("owner_id", user.id)
    .in(
      "name",
      SEED_RECIPES.map((recipe) => recipe.name),
    );
  if (checkError) return { error: checkError.message };
  const names = new Set(existing?.map((row) => row.name));
  const missing = SEED_RECIPES.filter((recipe) => !names.has(recipe.name));
  if (!missing.length) return { error: "All 12 starters are already in your library." };

  const { data: inserted, error } = await supabase
    .from("recipes")
    .insert(missing.map((recipe) => ({ ...recipe, owner_id: user.id })))
    .select("id");

  if (error) return { error: error.message };

  // Auto-bookmark them so they appear in Saved tab too.
  if (inserted) {
    await supabase.from("saved_recipes").insert(
      inserted.map((r: { id: string }) => ({
        user_id: user.id,
        recipe_id: r.id,
      })),
    );
  }

  revalidatePath("/recipes");
  return { ok: true, count: inserted?.length ?? 0 };
}
