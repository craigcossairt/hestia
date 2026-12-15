import { addDays, isCalendarDate, mondayOfWeek } from "@/lib/dates";
import type { Ingredient } from "@/lib/types/database";
import { scaleIngredients } from "@/lib/recipes/amount";
import type { Stock } from "./availability";
import { AISLE_ORDER, deriveGroceryList, type Aisle, type GroceryItem } from "./derive";

export type TripProfile = {
  shopping_trip: string;
  never_shop_items: string[] | null;
  usual_staples: string[] | null;
};
export type PlannedFood = {
  id: string;
  recipe_id: string;
  name: string;
  ingredients: Ingredient[];
  servings: number;
  batch: number;
  flexible: boolean;
  meal_date: string;
};
export type Extra = { id: string; name: string; qty: number; unit: string; aisle: Aisle };
export function shoppingWindow(today: string, week?: string) {
  const calendar = !!week && isCalendarDate(week);
  const from = calendar ? mondayOfWeek(week) : today;
  return { from, through: addDays(from, 6), calendar, week: mondayOfWeek(from) };
}
export function shoppingList(
  profile: TripProfile,
  meals: PlannedFood[],
  stock: Stock[],
  saved: { item_key: string; checked: boolean }[],
  extras: Extra[],
) {
  const trip = profile.shopping_trip;
  const overrides = new Map(saved.map((item) => [item.item_key, item]));
  const plan = meals.map((meal) => ({
    id: meal.id + "/" + meal.recipe_id,
    recipeName: meal.name,
    ingredients: scaleIngredients(meal.ingredients, meal.batch, meal.servings),
  }));
  const list = deriveGroceryList({
    trip,
    plan,
    pantry: stock,
    overrides,
    neverShop: profile.never_shop_items ?? [],
    staples: profile.usual_staples ?? [],
  });
  for (const { id, ...extra } of extras) {
    const key = trip + ":extra:" + id;
    if (overrides.get(key)?.checked) list.checked.add(key);
    const row: GroceryItem = {
      ...extra,
      key,
      extraId: id,
      fromRecipes: [],
      breakdown: ["Added to this trip"],
      changed: false,
    };
    const target = list.sections.find((s) => s.aisle === extra.aisle);
    if (!target) list.sections.push({ aisle: extra.aisle, items: [row] });
    else target.items.push(row);
    list.total++;
  }
  list.sections.sort((a, b) => AISLE_ORDER.indexOf(a.aisle) - AISLE_ORDER.indexOf(b.aisle));
  return { ...list, flexible: meals.filter((m) => m.flexible).length };
}
export function reconcileChecks<T extends { key: string }>(
  list: ReturnType<typeof shoppingList>,
  changes: T[],
) {
  const keys = new Set(list.sections.flatMap((s) => s.items.map((i) => i.key)));
  return { current: changes.filter((c) => keys.has(c.key)), stale: changes.filter((c) => !keys.has(c.key)) };
}
