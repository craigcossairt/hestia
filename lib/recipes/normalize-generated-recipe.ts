import type { Ingredient } from "@/lib/types/database";
import { parseIngredientLine } from "./parse-ingredient-line";

export function normalizeGeneratedRecipe<T extends { ingredients: Ingredient[] }>(recipe: T): T {
  return {
    ...recipe,
    ingredients: recipe.ingredients.map((item) => {
      if (item.qty > 0 && Number.isFinite(item.qty)) return item;
      const parsed = parseIngredientLine(item.name);
      return parsed ? { ...item, ...parsed } : { ...item, qty: 0, amount_kind: "unknown", raw: item.name };
    }),
  };
}
