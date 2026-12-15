import type { createClient } from "@/lib/supabase/server";
import { planningConflict } from "@/lib/recipes/diners";

// Use the same household check no matter which screen adds a meal.
export async function checkPlannedRecipe(
  db: Awaited<ReturnType<typeof createClient>>,
  owner: string,
  recipe: string,
) {
  const [profile, food] = await Promise.all([
    db.from("profiles").select("allergies,dietary_restrictions,family_json").eq("id", owner).single(),
    db
      .from("recipes")
      .select("name,ingredients_json,steps_json,tips_json,family_notes_json")
      .eq("id", recipe)
      .single(),
  ]);
  if (profile.error || food.error || !profile.data || !food.data)
    return "Couldn’t confirm this recipe and your household exclusions.";
  return planningConflict(
    [
      {
        recipe: {
          name: food.data.name,
          ingredients: food.data.ingredients_json ?? [],
          steps: food.data.steps_json ?? [],
          tips: food.data.tips_json ?? [],
          family_modifications: food.data.family_notes_json ?? [],
        },
      },
    ],
    profile.data,
  );
}
