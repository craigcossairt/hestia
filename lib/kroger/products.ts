// Kroger product search — given a free-text ingredient + a store's
// locationId, find the cheapest reasonable matching product and return
// its price + aisle. Cached in `kroger_price_cache` (24-hour TTL).
//
// Cache strategy: keyed on (location_id, lowercased query). Misses
// store a row with null fields so we don't keep retrying unfindable
// items. Hits older than 24h are refetched in-line — we don't do
// background refresh here to keep the runtime model simple. The price
// drift from one day to the next is small enough that stale-while-
// revalidate would be overkill.

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { krogerFetch } from "./client";
import { mapSettledLimit } from "@/lib/async";

const TTL_MS = 24 * 60 * 60 * 1000; // 24h

export interface KrogerProductMatch {
  productId: string | null;
  upc: string | null;
  description: string | null;
  priceCents: number | null; // regular shelf price
  salePriceCents: number | null; // promo / sale price if currently active
  aisleNumber: string | null;
  sizeText: string | null;
}

interface RawProductPrice {
  regular?: number;
  promo?: number;
}
interface RawProductItem {
  itemId?: string;
  size?: string;
  price?: RawProductPrice;
}
interface RawProductAisle {
  description?: string;
  number?: string;
}
interface RawProduct {
  productId: string;
  upc?: string;
  description?: string;
  brand?: string;
  items?: RawProductItem[];
  aisleLocations?: RawProductAisle[];
}
interface RawProductsResponse {
  data?: RawProduct[];
}

function dollarsToCents(d: number | undefined): number | null {
  if (d == null || !Number.isFinite(d) || d <= 0) return null;
  return Math.round(d * 100);
}

// Pick the cheapest item from a product's variants. Kroger products often
// have multiple sizes (e.g. 16oz vs 32oz of the same olive oil); we want
// the lowest-priced option for budget purposes.
function bestItem(items: RawProductItem[] | undefined): RawProductItem | null {
  if (!items?.length) return null;
  let best: RawProductItem | null = null;
  let bestCents = Infinity;
  for (const it of items) {
    const cents = dollarsToCents(it.price?.promo) ?? dollarsToCents(it.price?.regular);
    if (cents != null && cents < bestCents) {
      bestCents = cents;
      best = it;
    }
  }
  return best ?? items[0];
}

function pickProduct(products: RawProduct[]): KrogerProductMatch | null {
  if (products.length === 0) return null;
  // The API already returns best-relevance first. Take the first product
  // that has a usable price; otherwise fall back to first.
  for (const p of products) {
    const item = bestItem(p.items);
    const regular = dollarsToCents(item?.price?.regular);
    const promo = dollarsToCents(item?.price?.promo);
    if (regular != null || promo != null) {
      return {
        productId: p.productId,
        upc: p.upc ?? null,
        description: p.description ?? null,
        priceCents: regular,
        salePriceCents: promo,
        aisleNumber: p.aisleLocations?.[0]?.number ?? null,
        sizeText: item?.size ?? null,
      };
    }
  }
  // No priced match — return the top result with nulls so callers can
  // still display a name and avoid re-querying immediately.
  const p = products[0];
  return {
    productId: p.productId,
    upc: p.upc ?? null,
    description: p.description ?? null,
    priceCents: null,
    salePriceCents: null,
    aisleNumber: p.aisleLocations?.[0]?.number ?? null,
    sizeText: bestItem(p.items)?.size ?? null,
  };
}

interface CacheRow {
  product_id: string | null;
  upc: string | null;
  description: string | null;
  price_cents: number | null;
  sale_price_cents: number | null;
  aisle_number: string | null;
  size_text: string | null;
  fetched_at: string;
}

function rowToMatch(row: CacheRow): KrogerProductMatch {
  return {
    productId: row.product_id,
    upc: row.upc,
    description: row.description,
    priceCents: row.price_cents,
    salePriceCents: row.sale_price_cents,
    aisleNumber: row.aisle_number,
    sizeText: row.size_text,
  };
}

// A successful empty search is cacheable. An unavailable provider is not.
async function lookupOne(locationId: string, query: string) {
  const json = await krogerFetch<RawProductsResponse>({
    path: "/products",
    scope: "product.compact",
    query: {
      "filter.term": query,
      "filter.locationId": locationId,
      "filter.limit": 5,
    },
  });
  return Array.isArray(json?.data) ? pickProduct(json.data) : undefined;
}

type CacheWrite = CacheRow & { location_id: string; query: string };

async function saveMatches(rows: CacheWrite[]) {
  if (!rows.length) return;
  // Only this server-side, provider-derived batch goes through the shared cache writer.
  // A read-only or unavailable cache must not discard live prices.
  try {
    const { error } = await createAdminClient()
      .from("kroger_price_cache")
      .upsert(rows, { onConflict: "location_id,query" });
    if (error) console.warn("Kroger price cache write failed.");
  } catch {
    console.warn("Kroger price cache unavailable.");
  }
}

// Look up many ingredients in parallel. Returns a Map keyed by the
// original (lowercased) query string. Items with no Kroger match map
// to null so callers can preserve list order.
export async function lookupPricesForList(args: {
  supabase: SupabaseClient;
  locationId: string;
  queries: string[];
  // Force-refresh path: when true, every lookup ignores the cache and
  // refetches live from Kroger. Used by the /shop refresh button.
  bypassCache?: boolean;
}): Promise<Map<string, KrogerProductMatch | null>> {
  const result = new Map<string, KrogerProductMatch | null>();
  const unique = [...new Set(args.queries.map((q) => q.trim().toLowerCase()).filter(Boolean))];
  if (!unique.length) return result;
  const missing = new Set(unique);
  if (!args.bypassCache) {
    const { data } = await args.supabase
      .from("kroger_price_cache")
      .select(
        "query, product_id, upc, description, price_cents, sale_price_cents, aisle_number, size_text, fetched_at",
      )
      .eq("location_id", args.locationId)
      .in("query", unique);
    for (const row of data ?? []) {
      const query = String(row.query);
      if (Date.now() - new Date(row.fetched_at).getTime() < TTL_MS && (!row.product_id || row.upc)) {
        result.set(query, row.product_id ? rowToMatch(row as CacheRow) : null);
        missing.delete(query);
      }
    }
  }
  const queries = [...missing];
  const matches = await mapSettledLimit(queries, 4, (query) => lookupOne(args.locationId, query));
  const rows: CacheWrite[] = [];
  const fetchedAt = new Date().toISOString();
  matches.forEach((outcome, i) => {
    const query = queries[i];
    const match = outcome.status === "fulfilled" ? outcome.value : undefined;
    result.set(query, match ?? null);
    if (match === undefined) return;
    rows.push({
      location_id: args.locationId,
      query,
      product_id: match?.productId ?? null,
      upc: match?.upc ?? null,
      description: match?.description ?? null,
      price_cents: match?.priceCents ?? null,
      sale_price_cents: match?.salePriceCents ?? null,
      aisle_number: match?.aisleNumber ?? null,
      size_text: match?.sizeText ?? null,
      fetched_at: fetchedAt,
    });
  });
  await saveMatches(rows);
  return result;
}
