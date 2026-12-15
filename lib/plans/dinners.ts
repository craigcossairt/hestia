import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "@/lib/dates";
export type Dinner = {
  id: string;
  recipe_id: string;
  batch_servings: number;
  include_in_shop: boolean;
  recipes: { name: string; time_min: number | null } | null;
};
export async function getDinners(db: SupabaseClient, ownerId: string, week: string) {
  const { data, error } = await db
    .from("flexible_dinners")
    .select("id,recipe_id,batch_servings,include_in_shop,recipes:recipe_id(name,time_min)")
    .eq("user_id", ownerId)
    .eq("week_start", week)
    .order("created_at");
  if (error) throw new Error("Couldn’t load the week’s dinners.");
  return (data ?? []) as unknown as Dinner[];
}
export function availableDinners(week: string, today: string, taken: string[]) {
  const open = Array.from({ length: 7 }, (_, i) => addDays(week, i)).filter((day) => !taken.includes(day));
  return [...open.filter((day) => day >= today), ...open.filter((day) => day < today)];
}
