import { isCalendarDate } from "@/lib/dates";
import type { SupabaseClient } from "@supabase/supabase-js";
import { shoppingList, type TripProfile } from "./trip";

export async function loadTrip(...args: Parameters<typeof loadMeasuredTrip>) {
  return (await loadMeasuredTrip(...args)).list;
}
export async function loadMeasuredTrip(
  db: SupabaseClient,
  userId: string,
  profile: TripProfile,
  from: string,
) {
  const started = performance.now();
  const trip = profile.shopping_trip;
  const [plans, stock, checks, extras] = await Promise.all([
    db.rpc("shopping_meals", { p_start: from }),
    db
      .from("pantry_items")
      .select("name,qty,unit,package_size")
      .eq("user_id", userId)
      .or("expires_at.is.null,expires_at.gte.now"),
    db
      .from("grocery_overrides")
      .select("item_key,checked")
      .eq("user_id", userId)
      .like("item_key", trip + ":%")
      .order("updated_at", { ascending: false }),
    db
      .from("shopping_extras")
      .select("id,name,qty,unit,aisle")
      .eq("user_id", userId)
      .eq("trip", trip)
      .order("added_at"),
  ]);
  if (plans.error || stock.error || checks.error || extras.error)
    throw new Error("Couldn’t load the current shopping list.");
  const before = performance.now();
  const list = shoppingList(
    profile,
    plans.data ?? [],
    stock.data ?? [],
    checks.data ?? [],
    extras.data ?? [],
  );
  const end = performance.now();
  return { list, elapsed: Math.round(end - started), compute: Math.round((end - before) * 100) / 100 };
}

export async function refreshTrip(db: SupabaseClient, userId: string, from: string) {
  if (typeof from !== "string" || !isCalendarDate(from)) throw new Error("Invalid shopping period.");
  const { data, error } = await db
    .from("profiles")
    .select("usual_staples,never_shop_items,shopping_trip,preferred_kroger_location_id")
    .eq("id", userId)
    .single();
  if (error || !data) throw new Error("Reopen your shopping list.");
  return {
    list: await loadTrip(db, userId, data, from),
    store: data.preferred_kroger_location_id as string | null,
  };
}
