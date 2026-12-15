import type { SupabaseClient } from "@supabase/supabase-js";
import type { Ingredient } from "@/lib/types/database";
import { mondayOfWeek } from "@/lib/dates";
import { selectDiners, type Diners } from "@/lib/recipes/diners";
import { getDinners } from "./dinners";
import { dinnerIdeas, dueSoon } from "./suggest";
import type { Stock } from "@/lib/grocery/availability";

export type TonightPreferences = { diners: Diners; staples: string[]; neverShop: string[] };
export type TonightSlot = {
  id: string;
  status: string;
  recipe_id: string | null;
  is_leftover_of: string | null;
  batch_servings: number | null;
  prepared: boolean;
  ingredients_json: Ingredient[] | null;
  recipes: {
    name: string;
    time_min: number | null;
    servings: number;
  } | null;
};
export function preferences(
  profile: Parameters<typeof selectDiners>[0] & {
    usual_staples?: string[] | null;
    never_shop_items?: string[] | null;
  },
): TonightPreferences {
  return {
    diners: selectDiners(profile),
    staples: profile.usual_staples ?? [],
    neverShop: profile.never_shop_items ?? [],
  };
}

export async function findDinners(
  db: SupabaseClient,
  userId: string,
  date: string,
  zone: string,
  prefs: TonightPreferences,
  wanted: string[] = [],
  skip: string[] = [],
) {
  const [dinners, pantry] = await Promise.all([
    getDinners(db, userId, mondayOfWeek(date)),
    db
      .from("pantry_items")
      .select("name,qty,unit,package_size,expires_at")
      .eq("user_id", userId)
      .gt("qty", 0)
      .or("expires_at.is.null,expires_at.gte.now"),
  ]);
  if (pantry.error) throw new Error("Couldn’t read your inventory.");
  const stock = (pantry.data ?? []) as Stock[];
  const soon = dueSoon(stock, date, zone).slice(0, 4);
  const terms = wanted.length ? wanted : soon.map((i) => i.name);
  const { data, error } = await db.rpc("dinner_candidates", { p_use: terms });
  if (error) throw new Error("Couldn’t load dinner suggestions.");
  const ideas = dinnerIdeas(data ?? [], stock, prefs, prefs.diners, date, zone, wanted, [
    ...skip,
    ...dinners.map((d) => d.recipe_id),
  ]);
  return { ideas, dinners, stock, soon };
}
