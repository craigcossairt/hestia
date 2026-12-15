"use server";
import { createClient } from "@/lib/supabase/server";
import { dateInTimeZone, normalizeTimeZone } from "@/lib/dates";
import { findDinners, preferences } from "@/lib/plans/tonight";
import { itemNames } from "@/lib/plans/suggest";

export async function suggestDinner(input: string, skip: string[]) {
  if (typeof input !== "string" || input.length > 300 || !Array.isArray(skip) || skip.length > 5)
    return { error: "Use a short list of ingredients." };
  const db = await createClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) return { error: "Sign in again to find recipes." };
  try {
    const { data, error } = await db
      .from("profiles")
      .select(
        "timezone,allergies,disliked_foods,dietary_restrictions,family_json,usual_staples,never_shop_items",
      )
      .eq("id", user.id)
      .single();
    if (error || !data) throw new Error();
    const zone = normalizeTimeZone(data.timezone);
    const { ideas } = await findDinners(
      db,
      user.id,
      dateInTimeZone(new Date(), zone),
      zone,
      preferences(data),
      itemNames(input),
      skip,
    );
    return { ideas };
  } catch {
    return { error: "Suggestions aren’t available right now. Your saved recipes are still in the library." };
  }
}
