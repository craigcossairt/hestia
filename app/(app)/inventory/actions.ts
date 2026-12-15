"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { dayBoundsUtc, isCalendarDate, normalizeTimeZone } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";
import type { PantryLocation, PantrySource } from "@/lib/types/database";

async function getUserOrRedirect() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  return { supabase, user };
}

function bumpRevalidations() {
  revalidatePath("/inventory");
  revalidatePath("/shop");
  revalidatePath("/today");
  revalidatePath("/recipes", "layout");
}

export async function addPantryItem(item: {
  name: string;
  qty?: number;
  package_size?: string | null;
  unit?: string;
  location?: PantryLocation;
  source?: PantrySource;
  expires_at?: string | null;
  expires_on?: string | null;
  photo_url?: string | null;
}) {
  const { supabase, user } = await getUserOrRedirect();
  if (
    !item.name.trim() ||
    !Number.isFinite(item.qty ?? 1) ||
    (item.qty ?? 1) <= 0 ||
    (!item.unit?.trim() && item.unit !== undefined) ||
    (item.package_size?.length ?? 0) > 60
  )
    return { error: "Check the name, amount, unit and package size." };
  const date = item.expires_on
    ? await endOfHouseholdDay(supabase, user.id, item.expires_on)
    : { expiresAt: item.expires_at ?? null };
  if ("error" in date) return { error: date.error };
  const expiresAt = date.expiresAt;
  const { error } = await supabase.from("pantry_items").insert({
    user_id: user.id,
    name: item.name.toLowerCase().trim(),
    qty: item.qty ?? 1,
    package_size: item.package_size?.trim() || null,
    unit: item.unit ?? "each",
    location: item.location ?? "pantry",
    source: item.source ?? "manual",
    expires_at: expiresAt,
    photo_url: item.photo_url ?? null,
  });
  if (error) return { error: error.message };
  bumpRevalidations();
}

// Quick-add path: if an item with the same name+unit+location already exists,
// bump its quantity instead of inserting a duplicate row. Falls back to
// addPantryItem when no match.
export async function addOrIncrementPantryItem(item: {
  name: string;
  qty: number;
  unit: string;
  location: PantryLocation;
  source?: PantrySource;
  // Set on insert. On update we preserve the existing row's photo
  // (incrementing qty shouldn't change the saved image) so re-scanning
  // an item never overwrites a photo the user might have manually
  // updated later.
  photo_url?: string | null;
}) {
  const { supabase, user } = await getUserOrRedirect();
  const normalizedName = item.name.toLowerCase().trim();

  if (!normalizedName || !Number.isFinite(item.qty) || item.qty <= 0 || !item.unit.trim())
    return { error: "Check the name, amount and unit." };
  const { data: existing, error: readError } = await supabase
    .from("pantry_items")
    .select("id, qty")
    .eq("user_id", user.id)
    .eq("name", normalizedName)
    .eq("unit", item.unit)
    .eq("location", item.location)
    .is("package_size", null)
    .is("expires_at", null)
    .limit(1)
    .maybeSingle();

  if (readError) return { error: "Couldn’t check existing stock. Please retry." };
  if (existing) {
    const { data: updated, error } = await supabase
      .from("pantry_items")
      .update({ qty: (existing.qty ?? 0) + item.qty })
      .eq("id", existing.id)
      .eq("qty", existing.qty)
      .eq("unit", item.unit)
      .is("package_size", null)
      .is("expires_at", null)
      .eq("user_id", user.id)
      .select("id")
      .maybeSingle();
    if (error || !updated) return { error: "This item changed. Refresh inventory and try again." };
  } else {
    const { error } = await supabase.from("pantry_items").insert({
      user_id: user.id,
      name: normalizedName,
      qty: item.qty,
      unit: item.unit,
      location: item.location,
      source: item.source ?? "manual",
      photo_url: item.photo_url ?? null,
    });
    if (error) return { error: error.message };
  }

  bumpRevalidations();
}

export async function bulkAddPantryItems(
  items: Array<{
    name: string;
    qty: number;
    unit: string;
    location: PantryLocation;
  }>,
  source: PantrySource = "bulk",
) {
  if (items.length === 0) return;
  const { supabase, user } = await getUserOrRedirect();
  const { error } = await supabase.from("pantry_items").insert(
    items.map((i) => ({
      user_id: user.id,
      name: i.name.toLowerCase().trim(),
      qty: i.qty,
      unit: i.unit,
      location: i.location,
      source,
    })),
  );
  if (error) return { error: error.message };
  bumpRevalidations();
}

async function endOfHouseholdDay(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  date: string,
) {
  if (!isCalendarDate(date)) return { error: "Choose a valid use-by date." };
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("timezone")
    .eq("id", userId)
    .single();
  if (error || !profile) return { error: "Couldn’t read your household timezone. Try again." };
  try {
    return {
      expiresAt: new Date(
        Date.parse(dayBoundsUtc(date, normalizeTimeZone(profile.timezone)).end) - 1,
      ).toISOString(),
    };
  } catch {
    return { error: "Choose a valid date in the household timezone." };
  }
}

const correction = z.object({
  id: z.string().uuid(),
  qty: z.number().finite().min(0).max(1000000),
  unit: z.string().trim().min(1).max(80),
  size: z.string().trim().max(60).nullable(),
  useBy: z.string().refine(isCalendarDate).nullable().optional(),
  was: z.object({
    qty: z.number().finite().nonnegative(),
    unit: z.string(),
    pack: z.string().nullable(),
    expiresAt: z.string().nullable(),
  }),
});
// Compare every value that the cook saw. An old card cannot overwrite a
// deduction, unit correction or use-by date saved in another tab.
export async function correctStock(input: z.infer<typeof correction>) {
  const parsed = correction.safeParse(input);
  if (!parsed.success) return { error: "Check the amount, unit, package size and date." };
  const { supabase, user } = await getUserOrRedirect();
  const { id, qty, was, unit, size, useBy } = parsed.data;
  const date = useBy ? await endOfHouseholdDay(supabase, user.id, useBy) : { expiresAt: useBy };
  if ("error" in date) return { error: date.error };
  const table = supabase.from("pantry_items");
  const query =
    qty === 0
      ? table.delete()
      : table.update({
          qty,
          unit,
          package_size: size || null,
          ...(date.expiresAt !== undefined ? { expires_at: date.expiresAt } : {}),
        });
  query.eq("id", id).eq("user_id", user.id).eq("qty", was.qty).eq("unit", was.unit);
  if (was.pack === null) query.is("package_size", null);
  else query.eq("package_size", was.pack);
  if (was.expiresAt === null) query.is("expires_at", null);
  else query.eq("expires_at", was.expiresAt);
  const { data, error } = await query.select("id").maybeSingle();
  if (error || !data)
    return { error: "The item changed or couldn’t be saved. Refresh to check the current stock." };
  bumpRevalidations();
  return { ok: true };
}
