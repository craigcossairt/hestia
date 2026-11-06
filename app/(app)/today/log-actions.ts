"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { localDateTimeToUtc, normalizeTimeZone, timeInTimeZone } from "@/lib/dates";
import type { Slot } from "@/lib/types/database";

const SlotSchema = z.enum(["breakfast", "lunch", "dinner", "dessert", "snack", "beverage"]);
const Macro = z.number().finite().min(0).max(20000).nullable();
const CustomMeal = z.object({
  recipe_id: z.string().uuid().nullable().optional(), custom_name: z.string().trim().min(1).max(300).nullable().optional(),
  slot: SlotSchema.nullable().optional(), family_member_id: z.string().min(1).max(100).nullable().optional(),
  logged_at: z.string().datetime({ offset: true }).nullable().optional(), request_id: z.string().uuid().optional(),
  kcal: Macro, protein: Macro, carbs: Macro, fat: Macro,
});
async function getUserOrRedirect() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  return { supabase, user };
}
function refreshMeals() {
  for (const path of ["/today", "/plan", "/stats", "/shop", "/inventory"]) revalidatePath(path);
}

export async function logPlannedMeal(planEntryId: string) {
  if (!z.string().uuid().safeParse(planEntryId).success) return { error: "Invalid meal." };
  const { supabase, user } = await getUserOrRedirect();
  const [entry, profile] = await Promise.all([
    supabase.from("meal_plan_entries").select("date").eq("id", planEntryId).eq("user_id", user.id).maybeSingle(),
    supabase.from("profiles").select("timezone").eq("id", user.id).single(),
  ]);
  if (entry.error || profile.error) return { error: entry.error?.message ?? profile.error?.message };
  if (!entry.data) return { error: "Meal not found." };
  const zone = normalizeTimeZone(profile.data?.timezone);
  // Use the selected plan's day, preserving a sensible local time. Noon avoids
  // DST gaps when recording a historical meal at today's clock time.
  let loggedAt: string;
  try { loggedAt = localDateTimeToUtc(entry.data.date, timeInTimeZone(new Date(), zone), zone); }
  catch { loggedAt = localDateTimeToUtc(entry.data.date, "12:00", zone); }
  const { error } = await supabase.rpc("log_household_meal", { p_payload: { plan_entry_id: planEntryId, logged_at: loggedAt } });
  if (error) return { error: error.message };
  refreshMeals(); return { ok: true as const };
}

export async function skipPlannedMeal(planEntryId: string) {
  const { supabase, user } = await getUserOrRedirect();
  const { error } = await supabase.from("meal_plan_entries").update({ status: "skipped" }).eq("id", planEntryId).eq("user_id", user.id).eq("status", "planned");
  if (error) return { error: error.message };
  refreshMeals(); return { ok: true as const };
}

export async function logCustomMeal(payload: {
  recipe_id?: string | null; custom_name?: string | null; slot?: Slot | null;
  family_member_id?: string | null; logged_at?: string | null; request_id?: string;
  kcal: number | null; protein: number | null; carbs: number | null; fat: number | null;
}) {
  const parsed = CustomMeal.safeParse(payload);
  if (!parsed.success) return { error: "Check the meal date and nutrition values." };
  if (!parsed.data.recipe_id && !parsed.data.custom_name) return { error: "Need a recipe or a name." };
  const { supabase } = await getUserOrRedirect();
  const { error } = await supabase.rpc("log_household_meal", { p_payload: {
    ...parsed.data, logged_at: parsed.data.logged_at ?? new Date().toISOString(),
    kcal: parsed.data.kcal == null ? null : Math.round(parsed.data.kcal),
    protein: parsed.data.protein == null ? null : Math.round(parsed.data.protein),
    carbs: parsed.data.carbs == null ? null : Math.round(parsed.data.carbs),
    fat: parsed.data.fat == null ? null : Math.round(parsed.data.fat),
  } });
  if (error) return { error: error.message };
  refreshMeals(); return { ok: true as const };
}

export async function removeMealLog(logId: string) {
  const { supabase } = await getUserOrRedirect();
  const { error } = await supabase.rpc("remove_household_meal", { p_log_id: logId });
  if (error) return { error: error.message };
  refreshMeals(); return { ok: true as const };
}
export const undoLog = removeMealLog;
