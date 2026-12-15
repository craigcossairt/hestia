import type { Recipe } from "@/lib/types/database";
import { scaleIngredients, scalingWarnings } from "./amount";
import { identify, resolveFlow } from "./flow";

// Keep the saved and online readers on the same scaled amounts. Only a
// reviewed map can replace quantity references in the original wording.
export function cookView(recipe: Recipe, batch: number) {
  const original = identify(recipe.ingredients_json, "i");
  const steps = identify(recipe.steps_json, "s");
  const ratio = batch / recipe.servings;
  const items = scaleIngredients(original, batch, recipe.servings);
  const warnings = scalingWarnings(items, ratio);
  const chart = resolveFlow(recipe.flow_json?.reviewed ? recipe.flow_json : null, original, steps, ratio);
  return { items, warnings, chart };
}
