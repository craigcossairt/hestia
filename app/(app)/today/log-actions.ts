"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { isCalendarDate, localDateTimeToUtc, normalizeTimeZone, timeInTimeZone } from "@/lib/dates";
import type { Slot } from "@/lib/types/database";

const SlotSchema = z.enum(["breakfast", "lunch", "dinner", "dessert", "snack", "beverage"]);
const Macro = z.number().finite().min(0).max(20000).nullable();
const CustomMeal = z.object({
  recipe_id: z.string().uuid().nullable().optional(),
  custom_name: z.string().trim().min(1).max(300).nullable().optional(),
  slot: SlotSchema.nullable().optional(),
  family_member_id: z.string().min(1).max(100).nullable().optional(),
  logged_at: z.string().datetime({ offset: true }).nullable().optional(),
  request_id: z.string().uuid().optional(),
  kcal: Macro,
  protein: Macro,
  carbs: Macro,
  fat: Macro,
});
async function getUserOrRedirect() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  return { supabase, user };
}
function refreshMeals() {
  for (const path of ["/today", "/plan", "/stats", "/shop", "/inventory"]) revalidatePath(path);
}

const plannedMeal = z.object({
  id: z.string().uuid(),
  recipeId: z.string().uuid(),
  date: z.string().refine(isCalendarDate),
  slot: SlotSchema,
});
type PresentedMeal = { id: string; recipeId: string; date: string; slot: string };

export async function logPlannedMeal(meal: PresentedMeal, portions?: number) {
  const parsed = plannedMeal.safeParse(meal);
  if (!parsed.success) return { error: "Invalid meal." };
  const { id, recipeId, date, slot } = parsed.data;
  const { supabase, user } = await getUserOrRedirect();
  if (portions != null && (!Number.isFinite(portions) || portions <= 0 || portions > 100))
    return { error: "Check the number of portions." };
  const { data: profile, error: readError } = await supabase
    .from("profiles")
    .select("timezone")
    .eq("id", user.id)
    .single();
  if (readError) return { error: "Couldn’t read the time zone. Please try again." };
  const zone = normalizeTimeZone(profile.timezone);
  // Log against the meal the user actually saw, even after a move or swap
  // in another tab. The database checks the day, recipe and slot together.
  let loggedAt: string;
  try {
    loggedAt = localDateTimeToUtc(date, timeInTimeZone(new Date(), zone), zone);
  } catch {
    loggedAt = localDateTimeToUtc(date, "12:00", zone);
  }
  const { error } = await supabase.rpc("log_household_meal", {
    p_payload: {
      plan_entry_id: id,
      expected_recipe: recipeId,
      expected_slot: slot,
      logged_at: loggedAt,
      portions,
    },
  });
  if (error)
    return {
      error: error.code === "P0001" ? error.message : "Couldn’t log this meal. Reopen it and try again.",
    };
  refreshMeals();
  return { ok: true as const };
}

export async function skipPlannedMeal(meal: PresentedMeal, skip: boolean) {
  const parsed = plannedMeal.safeParse(meal);
  if (!parsed.success || typeof skip !== "boolean") return { error: "Invalid meal." };
  const { id, recipeId, date, slot } = parsed.data;
  const { supabase } = await getUserOrRedirect();
  const { error } = await supabase.rpc("set_meal_skipped", {
    p_id: id,
    p_recipe: recipeId,
    p_date: date,
    p_slot: slot,
    p_skip: skip,
  });
  if (error)
    return { error: error.code === "P0001" ? error.message : "Couldn’t update this meal. Please refresh." };
  refreshMeals();
  return { ok: true as const };
}

export async function logCustomMeal(payload: {
  recipe_id?: string | null;
  custom_name?: string | null;
  slot?: Slot | null;
  family_member_id?: string | null;
  logged_at?: string | null;
  request_id?: string;
  kcal: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
}) {
  const parsed = CustomMeal.safeParse(payload);
  if (!parsed.success) return { error: "Check the meal date and nutrition values." };
  if (!parsed.data.recipe_id && !parsed.data.custom_name) return { error: "Need a recipe or a name." };
  const { supabase } = await getUserOrRedirect();
  const { error } = await supabase.rpc("log_household_meal", {
    p_payload: {
      ...parsed.data,
      logged_at: parsed.data.logged_at ?? new Date().toISOString(),
      kcal: parsed.data.kcal == null ? null : Math.round(parsed.data.kcal),
      protein: parsed.data.protein == null ? null : Math.round(parsed.data.protein),
      carbs: parsed.data.carbs == null ? null : Math.round(parsed.data.carbs),
      fat: parsed.data.fat == null ? null : Math.round(parsed.data.fat),
    },
  });
  if (error) return { error: error.message };
  refreshMeals();
  return { ok: true as const };
}

export async function removeMealLog(logId: string) {
  const { supabase } = await getUserOrRedirect();
  const { error } = await supabase.rpc("remove_household_meal", { p_log_id: logId });
  if (error) return { error: error.message };
  refreshMeals();
  return { ok: true as const };
}
export const undoLog = removeMealLog;

const freeze = z.object({
  id: z.string().uuid(),
  frozen: z.number().min(0).max(100),
  previous: z.number().min(0).max(100),
  thaw: z.string().refine(isCalendarDate).nullable(),
  previousDate: z.string().refine(isCalendarDate).nullable(),
});
export async function storePortions(input: z.infer<typeof freeze>) {
  const parsed = freeze.safeParse(input);
  if (!parsed.success) return { error: "Check the portions and reminder date." };
  const { supabase } = await getUserOrRedirect();
  const { id, frozen, previous, thaw, previousDate } = parsed.data;
  const { error } = await supabase.rpc("set_frozen_portions", {
    p_id: id,
    p_frozen: frozen,
    p_previous: previous,
    p_thaw: thaw,
    p_previous_date: previousDate,
  });
  if (error)
    return {
      error: error.code === "P0001" ? error.message : "Couldn’t update those portions. Refresh inventory.",
    };
  refreshMeals();
  return { ok: true };
}
export async function eatLeftovers(input: { id: string; slot: Slot; portions: number; request: string }) {
  const parsed = z
    .object({
      id: z.string().uuid(),
      slot: SlotSchema,
      portions: z.number().positive().max(100),
      request: z.string().uuid(),
    })
    .safeParse(input);
  if (!parsed.success) return { error: "Check the meal and amount." };
  const { supabase } = await getUserOrRedirect();
  const { id, slot, portions, request } = parsed.data;
  const { error } = await supabase.rpc("log_household_meal", {
    p_payload: { batch_id: id, slot, portions, request_id: request },
  });
  if (error)
    return {
      error: error.code === "P0001" ? error.message : "Couldn’t confirm this batch. Refresh inventory.",
    };
  refreshMeals();
  return { ok: true };
}
