import { H, Body, Label, Btn, Card, Mono } from "@/components/ds";
import { createClient } from "@/lib/supabase/server";
import { deriveGroceryList } from "@/lib/grocery/derive";
import { GroceryRow } from "@/components/grocery/grocery-row";
import { LogPurchaseForm } from "@/components/grocery/log-purchase-form";
import { BulkActionLink } from "@/components/grocery/bulk-actions";
import { ShopRefresh } from "@/components/grocery/shop-refresh";
import { clearCheckedGroceryItems } from "./actions";
import { GroceryPriceProvider, GroceryPriceSummary } from "@/components/grocery/price-provider";
import { OfflineShoppingSave } from "@/components/grocery/offline-shopping-save";
import { addDays, dateInTimeZone, normalizeTimeZone } from "@/lib/dates";
import { getUserKrogerSession } from "@/lib/kroger/oauth";
import { SendToCart } from "@/components/grocery/send-to-cart";
import type { Ingredient } from "@/lib/types/database";

interface ShopPageProps {
  // `fresh` is a millisecond `Date.now()` set by the Refresh-prices
  // button (see components/grocery/shop-refresh.tsx). The page parses
  // it as a number and only bypasses the Kroger price cache when the
  // value is finite, positive, NOT in the future, and at most 5
  // minutes old. Stale, future-dated, or tampered values (bookmarks,
  // hand-edited URLs, ?fresh=99999999999999) fall back to normal 24h-
  // TTL cached behavior so the cache-bypass can't be made permanent
  // by anyone sharing a /shop?fresh=… link.
  //
  // Typed as string | string[] because Next.js represents repeated
  // query keys (?fresh=a&fresh=b) as arrays — the impl takes the
  // first element.
  searchParams: Promise<{ fresh?: string | string[]; kroger?: string; reason?: string }>;
}

interface GroceryPurchaseRow {
  id: string;
  amount_cents: number;
  note: string | null;
  purchased_at: string;
}

const AISLE_LABELS: Record<string, string> = {
  produce: "produce",
  protein: "protein",
  dairy: "dairy",
  bakery: "bakery",
  frozen: "frozen",
  pantry: "pantry",
  spices: "spices",
};

export default async function ShopPage({ searchParams }: ShopPageProps) {
  const { fresh, kroger, reason } = await searchParams;
  const now = new Date();
  // Only honor `fresh` when it's a recent timestamp (< 5 minutes old)
  // AND not in the future. Without this guard:
  //  - a bookmarked or shared /shop?fresh=… URL would permanently
  //    bypass the 24h Kroger price cache (burns API quota, slow
  //    visits)
  //  - a tampered far-future timestamp (e.g. ?fresh=99999999999999)
  //    would yield a negative age and still pass any "<= TTL" check
  // The button generates a fresh Date.now() each click, so 5min is
  // plenty for the redirect to land.
  // Normalize array-shaped query (?fresh=a&fresh=b) to first value
  // before parsing.
  const FRESH_TTL_MS = 5 * 60 * 1000;
  const freshRaw = Array.isArray(fresh) ? fresh[0] : fresh;
  const freshMs = freshRaw ? Number(freshRaw) : NaN;
  const ageMs = now.getTime() - freshMs;
  const bypassPriceCache =
    Number.isFinite(freshMs) &&
    freshMs > 0 &&
    ageMs >= 0 &&
    ageMs <= FRESH_TTL_MS;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return (
      <div className="px-6 md:px-12 py-12 max-w-3xl mx-auto flex flex-col gap-4">
        <Label>this week</Label>
        <H size="xl" as="h1">
          Shop
        </H>
        <Body dim>Sign in to derive your grocery list from this week&apos;s plan.</Body>
      </div>
    );
  }

  const { data: profile, error: profileError } = await supabase.from("profiles")
    .select("preferred_kroger_location_id, preferred_kroger_location_name, preferred_kroger_chain, never_shop_items, timezone")
    .eq("id", user.id).maybeSingle();
  if (profileError) throw new Error("Unable to load shopping preferences.");
  const from = dateInTimeZone(now, normalizeTimeZone(profile?.timezone));
  const to = addDays(from, 7);
  const since = new Date(now.getTime() - 7 * 86400_000).toISOString();
  const [planRes, pantryRes, overridesRes, cookedRes, purchasesRes, spendRes] = await Promise.all([
    supabase.from("meal_plan_entries")
      .select("id, recipes:recipe_id(name, ingredients_json)")
      .eq("user_id", user.id).gte("date", from).lt("date", to)
      .eq("status", "planned").is("is_leftover_of", null),
    supabase.from("pantry_items").select("name, qty, unit").eq("user_id", user.id),
    supabase.from("grocery_overrides").select("item_key, checked").eq("user_id", user.id),
    supabase.from("cooking_batches").select("plan_entry_id").eq("user_id", user.id).not("plan_entry_id", "is", null),
    supabase.from("grocery_purchases").select("id, amount_cents, note, purchased_at")
      .eq("user_id", user.id).order("purchased_at", { ascending: false }).limit(8),
    supabase.rpc("grocery_spend_total", { p_since: since }),
  ]);
  if (planRes.error || pantryRes.error || overridesRes.error || cookedRes.error || purchasesRes.error || spendRes.error) {
    throw new Error("Unable to load the shopping list. Please try again.");
  }
  const purchases = (purchasesRes.data ?? []) as GroceryPurchaseRow[];
  const weekTotalCents = Number(spendRes.data ?? 0);
  const profileRes = { data: profile };
  const cooked = new Set((cookedRes.data ?? []).map((batch) => batch.plan_entry_id));

  const krogerLocationId =
    (profileRes.data as { preferred_kroger_location_id?: string | null } | null)
      ?.preferred_kroger_location_id ?? null;
  const krogerLocationName =
    (profileRes.data as { preferred_kroger_location_name?: string | null } | null)
      ?.preferred_kroger_location_name ?? null;
  const krogerChain =
    (profileRes.data as { preferred_kroger_chain?: string | null } | null)
      ?.preferred_kroger_chain ?? null;
  const neverShop =
    (profileRes.data as { never_shop_items?: string[] | null } | null)
      ?.never_shop_items ?? [];

  type PlanRow = { id: string; recipes: { name: string; ingredients_json: Ingredient[] } | null };
  const plan = ((planRes.data ?? []) as unknown as PlanRow[])
    .filter((r) => r.recipes != null && !cooked.has(r.id))
    .map((r) => ({
      recipeName: r.recipes!.name,
      ingredients: r.recipes!.ingredients_json ?? [],
    }));

  const overridesMap = new Map<string, { checked: boolean }>();
  for (const o of overridesRes.data ?? []) {
    overridesMap.set(o.item_key as string, { checked: !!o.checked });
  }

  const list = deriveGroceryList({
    plan,
    pantry: pantryRes.data ?? [],
    overrides: overridesMap,
    neverShop,
  });

  const allLines = list.sections.flatMap((section) => section.items.map(({ name, qty, unit }) => ({ name, qty, unit })));
  // Phase 2: do we have a usable Kroger user OAuth token? Drives the
  // Send-to-Cart button label (Connect vs Send). The button itself
  // does the actual auth/refresh dance — we only need to know whether
  // a token exists at all so the label reads sensibly.
  const krogerSession = krogerLocationId
    ? await getUserKrogerSession({ supabase, userId: user.id }).catch(() => null)
    : null;
  const isKrogerConnected = !!krogerSession;

  return (
    <GroceryPriceProvider lines={allLines} enabled={!!krogerLocationId} bypassCache={bypassPriceCache}>
    <div className="px-6 md:px-12 py-8 md:py-12 max-w-3xl mx-auto flex flex-col gap-8">
      <header className="flex flex-col gap-2">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-2">
            <Label>derived from your plan</Label>
            <H size="xl" as="h1">
              Shop
            </H>
          </div>
          <ShopRefresh withPrices={!!krogerLocationId} />
        </div>
        <Body size="lg" dim>
          {list.total} items · {list.inPantry} already in inventory
          {krogerLocationId && <GroceryPriceSummary />}
        </Body>
        {krogerLocationName ? (
          <Body size="xs" dim>
            Prices &amp; aisles from {krogerLocationName}
          </Body>
        ) : null}
        {krogerLocationId && allLines.length > 0 ? (
          <div className="mt-2">
            <SendToCart
              lines={allLines}
              isConnected={isKrogerConnected}
              chain={krogerChain}
              oauthStatus={kroger}
              oauthReason={reason}
            />
          </div>
        ) : null}
      </header>

      <OfflineShoppingSave ownerId={user.id} items={list.sections.flatMap((section) => section.items.map((item) => ({
        key: item.key, name: item.name, qty: item.qty, unit: item.unit, aisle: section.aisle, checked: list.checked.has(item.key),
      })))} />
      {list.sections.length === 0 ? (
        <Card className="p-8 text-center">
          <Body dim>
            No groceries needed. Either nothing is planned yet, or your
            inventory covers everything.
          </Body>
        </Card>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2 flex-wrap -mb-2">
            <BulkActionLink
              itemKeys={list.sections.flatMap((s) => s.items.map((i) => i.key))}
              action="check"
              className="font-mono text-[10.5px] uppercase tracking-[1.4px] text-ink-3 hover:text-ink transition-colors"
            >
              Select all
            </BulkActionLink>
            {list.checked.size > 0 ? (
              <form action={clearCheckedGroceryItems}>
                <Btn variant="ghost" size="sm" type="submit">
                  clear {list.checked.size} checked
                </Btn>
              </form>
            ) : null}
          </div>
          {list.sections.map(({ aisle, items }) => {
            const allKeys = items.map((i) => i.key);
            const allChecked = allKeys.every((k) => list.checked.has(k));
            return (
              <section key={aisle} className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-baseline gap-3">
                    <Label>{AISLE_LABELS[aisle] ?? aisle}</Label>
                    <Mono className="text-ink-3 text-[11px]">
                      {items.length}
                    </Mono>
                  </div>
                  <BulkActionLink
                    itemKeys={allKeys}
                    action={allChecked ? "uncheck" : "check"}
                  >
                    {allChecked ? "deselect" : "select"}
                  </BulkActionLink>
                </div>
                <ul className="flex flex-col">
                  {items.map((it) => {
                    return (
                      <GroceryRow
                        key={it.key}
                        itemKey={it.key}
                        name={it.name}
                        qty={it.qty}
                        unit={it.unit}
                        fromRecipes={it.fromRecipes}
                        initialChecked={list.checked.has(it.key)}
                      />
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </>
      )}

      <LogPurchaseForm recent={purchases} weekTotalCents={weekTotalCents} />
    </div>
    </GroceryPriceProvider>
  );
}
