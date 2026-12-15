import Link from "next/link";
import { H, Body, Label, Card, Mono } from "@/components/ds";
import { getViewer } from "@/lib/supabase/viewer";
import { loadMeasuredTrip } from "@/lib/grocery/load-trip";
import { shoppingWindow } from "@/lib/grocery/trip";
import { TripTools } from "@/components/grocery/trip-tools";
import { GroceryRow } from "@/components/grocery/grocery-row";
import { LogPurchaseForm } from "@/components/grocery/log-purchase-form";
import { BulkActionLink } from "@/components/grocery/bulk-actions";
import { ShopRefresh } from "@/components/grocery/shop-refresh";
import { GroceryPriceProvider, GroceryPriceSummary } from "@/components/grocery/price-provider";
import { OfflineShoppingSave } from "@/components/grocery/offline-shopping-save";
import { dateInTimeZone, normalizeTimeZone } from "@/lib/dates";
import { SendToCart } from "@/components/grocery/send-to-cart";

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
  searchParams: Promise<{ week?: string; fresh?: string | string[]; kroger?: string; reason?: string }>;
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
  const { fresh, kroger, reason, week: selectedWeek } = await searchParams;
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
  const bypassPriceCache = Number.isFinite(freshMs) && freshMs > 0 && ageMs >= 0 && ageMs <= FRESH_TTL_MS;
  const { supabase, user } = await getViewer();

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

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select(
      "preferred_kroger_location_id, preferred_kroger_location_name, preferred_kroger_chain,kroger_token_expires_at,never_shop_items,usual_staples,shopping_trip,timezone",
    )
    .eq("id", user.id)
    .maybeSingle();
  if (profileError || !profile) throw new Error("Unable to load shopping preferences.");
  const today = dateInTimeZone(now, normalizeTimeZone(profile.timezone));
  const { from, through, calendar, week } = shoppingWindow(today, selectedWeek);
  const since = new Date(now.getTime() - 7 * 86400_000).toISOString();
  const [{ list, elapsed, compute }, purchasesRes, spendRes] = await Promise.all([
    loadMeasuredTrip(supabase, user.id, profile, from),
    supabase
      .from("grocery_purchases")
      .select("id, amount_cents, note, purchased_at")
      .eq("user_id", user.id)
      .order("purchased_at", { ascending: false })
      .limit(8),
    supabase.rpc("grocery_spend_total", { p_since: since }),
  ]);
  const purchases = (purchasesRes.data ?? []) as GroceryPurchaseRow[];
  const weekTotalCents = Number(spendRes.data ?? 0);
  const krogerLocationId = profile.preferred_kroger_location_id;
  const krogerLocationName = profile.preferred_kroger_location_name;
  const krogerChain = profile.preferred_kroger_chain;
  const isKrogerConnected = !!profile.kroger_token_expires_at;
  const allLines = list.sections.flatMap((section) =>
    section.items.map(({ name, qty, unit, key, review }) => ({
      name,
      qty,
      unit,
      key,
      review,
      checked: list.checked.has(key),
    })),
  );
  const label = (date: string) =>
    new Date(date + "T12:00:00Z").toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  return (
    <GroceryPriceProvider lines={allLines} enabled={!!krogerLocationId} bypassCache={bypassPriceCache}>
      <div className="px-4 md:px-10 py-6 md:py-9 max-w-3xl mx-auto flex flex-col gap-5">
        <header className="flex flex-col gap-2">
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-col gap-2">
              <Label>
                {calendar ? "Plan week" : "Next seven days"} · {label(from)} – {label(through)}
              </Label>
              <H size="xl" as="h1">
                Shop
              </H>
            </div>
            <ShopRefresh withPrices={!!krogerLocationId} />
          </div>
          <Body size="lg" dim>
            {list.total - list.checked.size} left · {list.checked.size} checked · {list.inPantry} in inventory
            {krogerLocationId && <GroceryPriceSummary />}
          </Body>
          <nav aria-label="Shopping window" className="flex flex-wrap gap-3 text-sm">
            <Link
              className="min-h-11 inline-flex items-center underline"
              href={calendar ? "/shop" : "/shop?week=" + week}
            >
              {calendar ? "Next seven days" : "Use plan week"}
            </Link>
            <Link className="min-h-11 inline-flex items-center underline" href={"/plan?week=" + week}>
              Edit plan
            </Link>
            <Link className="min-h-11 inline-flex items-center underline" href="/inventory">
              Inventory
            </Link>
          </nav>
          {list.flexible > 0 && (
            <p className="text-sm">
              Includes {list.flexible} flexible {list.flexible === 1 ? "dinner" : "dinners"} from the week of{" "}
              {label(week)}.
            </p>
          )}
          {krogerLocationName ? (
            <Body size="xs" dim>
              Prices &amp; aisles from {krogerLocationName}
            </Body>
          ) : null}
          {krogerLocationId && allLines.length > 0 ? (
            <div className="mt-2">
              <SendToCart
                key={JSON.stringify([from, krogerLocationId, allLines])}
                from={from}
                store={krogerLocationId}
                lines={allLines}
                isConnected={isKrogerConnected}
                chain={krogerChain}
                oauthStatus={kroger}
                oauthReason={reason}
              />
            </div>
          ) : null}
        </header>

        <TripTools trip={profile.shopping_trip} />
        {list.excluded.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer min-h-11 py-2">
              Check at home or omitted · {list.excluded.length}
            </summary>
            <ul className="grid gap-2">
              {list.excluded.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
            <Link className="min-h-11 inline-flex items-center underline" href="/me#staples">
              Edit staples and exclusions
            </Link>
          </details>
        )}
        <OfflineShoppingSave
          elapsed={elapsed}
          compute={compute}
          ownerId={user.id}
          from={from}
          items={list.sections.flatMap((section) =>
            section.items.map((item) => ({
              key: item.key,
              name: item.name,
              qty: item.qty,
              unit: item.unit,
              aisle: section.aisle,
              checked: list.checked.has(item.key),
            })),
          )}
        />
        {list.sections.length === 0 ? (
          <Card className="p-8 text-center">
            <Body dim>
              No automatic purchases. Review any omitted ingredients above, add a household item, or plan
              another meal.
            </Body>
          </Card>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2 flex-wrap -mb-2">
              <BulkActionLink
                from={from}
                itemKeys={list.sections.flatMap((s) => s.items.map((i) => i.key))}
                action="check"
                className="min-h-11 text-sm underline"
              >
                Check all
              </BulkActionLink>
              {list.checked.size > 0 ? (
                <BulkActionLink from={from} itemKeys={[...list.checked]} action="uncheck">
                  Uncheck {list.checked.size}
                </BulkActionLink>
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
                      <Mono className="text-ink-3 text-[11px]">{items.length}</Mono>
                    </div>
                    <BulkActionLink from={from} itemKeys={allKeys} action={allChecked ? "uncheck" : "check"}>
                      {allChecked ? "Uncheck aisle" : "Check aisle"}
                    </BulkActionLink>
                  </div>
                  <ul className="flex flex-col">
                    {items.map((it) => {
                      return (
                        <GroceryRow
                          key={it.key}
                          item={it}
                          from={from}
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

        {purchasesRes.error || spendRes.error ? (
          <p>Spending history is unavailable.</p>
        ) : (
          <LogPurchaseForm recent={purchases} weekTotalCents={weekTotalCents} />
        )}
      </div>
    </GroceryPriceProvider>
  );
}
