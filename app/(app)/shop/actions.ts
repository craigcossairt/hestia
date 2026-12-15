"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { z } from "zod";
import { refreshTrip } from "@/lib/grocery/load-trip";
import { reconcileChecks } from "@/lib/grocery/trip";
import { AISLE_ORDER } from "@/lib/grocery/derive";
import { reviewCart, confirmedItems, type Selection } from "@/lib/kroger/package-size";
import { addToCart } from "@/lib/kroger/cart";
import { clearUserKrogerSession } from "@/lib/kroger/oauth";

export async function toggleGroceryItem(itemKey: string, nextChecked: boolean, from: string) {
  return setGroceryItemsChecked([itemKey], nextChecked, from);
}

const extraSchema = z.object({
  name: z.string().trim().min(1).max(160),
  qty: z.number().positive().max(10000),
  unit: z.string().trim().min(1).max(50),
  aisle: z.enum(AISLE_ORDER),
  trip: z.string().uuid(),
});
export async function addShoppingItem(input: z.infer<typeof extraSchema>) {
  const row = extraSchema.safeParse(input);
  if (!row.success) return { error: "Check the item, amount and unit." };
  const db = await createClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) return { error: "Sign in to add items." };
  const { error } = await db.from("shopping_extras").insert({ ...row.data, user_id: user.id });
  if (error) return { error: "Couldn’t add to this trip. Refresh and try again." };
  revalidatePath("/shop");
  return { ok: true };
}
export async function removeExtra(id: string) {
  const db = await createClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user || !z.string().uuid().safeParse(id).success) return { error: "Reopen this shopping trip." };
  const { error } = await db.from("shopping_extras").delete().eq("id", id).eq("user_id", user.id);
  if (error) return { error: "Couldn’t remove this item." };
  revalidatePath("/shop");
  return { ok: true };
}
export async function startTrip(previous: string) {
  const db = await createClient();
  const { error } = await db.rpc("start_shopping_trip", { p_previous: previous });
  if (error) return { error: "Check your current trip and try again." };
  revalidatePath("/shop");
  return { ok: true };
}

// Bulk-toggle a list of grocery item keys. Used by the "Select all" /
// "Clear section" affordances on /shop.
export async function setGroceryItemsChecked(itemKeys: string[], nextChecked: boolean, from: string) {
  if (
    !z.array(z.string().max(500)).min(1).max(1000).safeParse(itemKeys).success ||
    typeof nextChecked !== "boolean"
  )
    return { error: "Invalid list selection." };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { list } = await refreshTrip(supabase, user.id, from);
  if (
    reconcileChecks(
      list,
      itemKeys.map((key) => ({ key })),
    ).stale.length
  )
    return { error: "The list has changed. Refresh and review this selection." };
  const { error } = await supabase.from("grocery_overrides").upsert(
    itemKeys.map((k) => ({
      user_id: user.id,
      item_key: k,
      checked: nextChecked,
      updated_at: new Date().toISOString(),
    })),
    { onConflict: "user_id,item_key" },
  );
  if (error) return { error: "Couldn’t update this selection." };
  revalidatePath("/shop");
  return { ok: true };
}

// Log a single grocery trip's total. Stored in cents to avoid float drift.
export async function logGroceryPurchase(payload: {
  amountDollars: number;
  note?: string;
  purchasedAt?: string; // ISO
}) {
  if (!Number.isFinite(payload.amountDollars) || payload.amountDollars < 0) {
    return { error: "Enter a positive amount." };
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { error } = await supabase.from("grocery_purchases").insert({
    user_id: user.id,
    amount_cents: Math.round(payload.amountDollars * 100),
    note: payload.note?.trim() || null,
    purchased_at: payload.purchasedAt ?? new Date().toISOString(),
  });
  if (error) return { error: error.message };
  revalidatePath("/shop");
  revalidatePath("/stats");
  return { ok: true };
}

const selectedSchema = z
  .array(
    z.object({
      key: z.string().max(500),
      upc: z.string().regex(/^\d{8,14}$/),
      quantity: z.number().int().min(1).max(99),
      checked: z.boolean(),
      description: z.string().max(800),
      size: z.string().max(150).nullable(),
      price: z.number().int().nonnegative().nullable(),
    }),
  )
  .min(1)
  .max(250);

export async function sendToKrogerCart(selected: Selection[], from: string, expectedStore: string) {
  const parsed = selectedSchema.safeParse(selected);
  if (!parsed.success) return { error: "Check the selected products and package counts." };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { list, store } = await refreshTrip(supabase, user.id, from);
  if (!store || store !== expectedStore) return { error: "The store changed. Refresh before sending." };
  const keys = new Set(parsed.data.map((item) => item.key));
  const needed = list.sections.flatMap((s) =>
    s.items.filter((i) => keys.has(i.key)).map((i) => ({ ...i, checked: list.checked.has(i.key) })),
  );
  if (needed.length !== selected.length) return { error: "Your shopping list changed. Reopen the preview." };
  // Refresh against the selected store. The catalog can change while the
  // preview is open, and a deployment can have a read-only price cache.
  const { lookupPricesForList } = await import("@/lib/kroger/products");
  const fresh = await lookupPricesForList({
    supabase,
    locationId: store,
    queries: needed.map((i) => i.name),
    bypassCache: true,
  });
  const items = confirmedItems(reviewCart(needed, Object.fromEntries(fresh)), parsed.data);
  if (!items?.length)
    return {
      error:
        "Couldn’t confirm the same products, prices and quantities. Refresh prices and review your selection.",
    };

  const result = await addToCart({
    supabase,
    userId: user.id,
    items,
  });

  if (result.ok) {
    revalidatePath("/shop");
    return { ok: true, added: result.added ?? items.length, total: items.length };
  }
  if (result.reason === "no-token" || result.reason === "auth") {
    // Reset any half-stale session so next attempt starts cleanly.
    if (result.reason === "auth") {
      await clearUserKrogerSession({ supabase, userId: user.id });
    }
    return { needsAuth: true as const };
  }
  return { error: `Kroger rejected the request (status ${result.status}).` };
}

export async function removeGroceryPurchase(id: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { error } = await supabase.from("grocery_purchases").delete().eq("id", id).eq("user_id", user.id);
  if (error) return { error: error.message };
  revalidatePath("/shop");
  revalidatePath("/stats");
  return { ok: true };
}

export async function getGroceryPrices(names: string[], bypassCache = false) {
  if (names.length > 250 || names.some((name) => typeof name !== "string" || name.length > 200)) {
    return { error: "The list is too large to price." };
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Sign in to load prices." };
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("preferred_kroger_location_id")
    .eq("id", user.id)
    .maybeSingle();
  if (error || !profile?.preferred_kroger_location_id) return { error: "Choose a store in your profile." };
  try {
    const { lookupPricesForList } = await import("@/lib/kroger/products");
    const prices = await lookupPricesForList({
      supabase,
      locationId: profile.preferred_kroger_location_id,
      queries: names,
      bypassCache,
    });
    return { prices: Object.fromEntries(prices) };
  } catch {
    return { error: "Prices are unavailable. Your shopping list is ready to use." };
  }
}
