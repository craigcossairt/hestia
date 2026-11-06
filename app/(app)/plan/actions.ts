"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isCalendarDate } from "@/lib/dates";
import { z } from "zod";
import type { Slot } from "@/lib/types/database";

const slotSchema = z.enum(["breakfast", "lunch", "dinner", "dessert", "snack", "beverage"]);
const idSchema = z.string().uuid();
export type PlanUndo = { kind: "remove" | "move"; token: string };
export type PlanChangeResult = { error?: string; undo?: PlanUndo };

async function authenticated() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return { supabase, user };
}
function refreshPlan() {
  for (const path of ["/plan", "/today", "/shop"]) revalidatePath(path);
}

export async function setPlanSlot(args: { date: string; slot: Slot; recipe_id: string }): Promise<PlanChangeResult> {
  if (!isCalendarDate(args.date) || !slotSchema.safeParse(args.slot).success || !idSchema.safeParse(args.recipe_id).success) return { error: "Choose a valid date, meal and recipe." };
  const { supabase, user } = await authenticated();
  if (!user) return { error: "Sign in again to edit the plan." };
  const { error } = await supabase.rpc("set_plan_slot", { p_date: args.date, p_slot: args.slot, p_recipe_id: args.recipe_id });
  if (error) return { error: error.message };
  refreshPlan();
  return {};
}

export async function clearPlanSlot(entryId: string): Promise<PlanChangeResult> {
  if (!idSchema.safeParse(entryId).success) return { error: "Invalid meal." };
  const { supabase, user } = await authenticated();
  if (!user) return { error: "Sign in again to edit the plan." };
  const { data, error } = await supabase.rpc("remove_plan_entry", { p_entry_id: entryId });
  if (error) return { error: error.message };
  refreshPlan();
  return { undo: data?.undo_token ? { kind: "remove", token: data.undo_token } : undefined };
}

export async function movePlanEntry(args: { fromEntryId: string; toDate: string; toSlot: Slot }): Promise<PlanChangeResult> {
  if (!idSchema.safeParse(args.fromEntryId).success || !isCalendarDate(args.toDate) || !slotSchema.safeParse(args.toSlot).success) return { error: "Choose a valid destination." };
  const { supabase, user } = await authenticated();
  if (!user) return { error: "Sign in again to edit the plan." };
  const { data, error } = await supabase.rpc("move_plan_entry", { p_entry_id: args.fromEntryId, p_date: args.toDate, p_slot: args.toSlot });
  if (error) return { error: error.message };
  refreshPlan();
  return { undo: data?.undo_token ? { kind: "move", token: data.undo_token } : undefined };
}

export async function undoPlanChange(undo: PlanUndo): Promise<PlanChangeResult> {
  if (!idSchema.safeParse(undo.token).success || !["move", "remove"].includes(undo.kind)) return { error: "Invalid undo request." };
  const { supabase, user } = await authenticated();
  if (!user) return { error: "Sign in again to edit the plan." };
  const { error } = await supabase.rpc(undo.kind === "move" ? "undo_plan_move" : "restore_plan_entry", { p_token: undo.token });
  if (error) return { error: error.message };
  refreshPlan();
  return {};
}
