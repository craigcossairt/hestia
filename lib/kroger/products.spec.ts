import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, expect, it, vi } from "vitest";
import { lookupPricesForList } from "./products";

const { fetchProducts, writer, upsert } = vi.hoisted(() => ({
  fetchProducts: vi.fn(),
  writer: vi.fn(),
  upsert: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("./client", () => ({ krogerFetch: fetchProducts }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: writer }));

function clients() {
  const read = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockResolvedValue({ data: [] }),
    upsert: vi.fn().mockRejectedValue(new Error("Read-only client")),
  };
  const from = vi.fn(() => read);
  const cache = vi.fn(() => ({ upsert }));
  writer.mockReturnValue({ from: cache });
  upsert.mockResolvedValue({ error: null });
  return { read, from, cache, supabase: { from } as unknown as SupabaseClient };
}

const store = "store-1";
const product = { productId: "1", upc: "123", items: [{ price: { regular: 2.5 } }] };
afterEach(() => {
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

it("reads with the user client and refreshes matches and confirmed misses in one server write", async () => {
  const { read, from, cache, supabase } = clients();
  fetchProducts
    .mockResolvedValueOnce({ data: [product] })
    .mockResolvedValueOnce({ data: [] })
    .mockResolvedValueOnce(null)
    .mockRejectedValueOnce(new Error("offline"));
  const prices = await lookupPricesForList({
    supabase,
    locationId: store,
    queries: [" Oats ", "oats", "rice", "water", "salt"],
  });
  expect(from).toHaveBeenCalledWith("kroger_price_cache");
  expect(read.upsert).not.toHaveBeenCalled();
  expect(fetchProducts).toHaveBeenCalledTimes(4);
  expect(cache).toHaveBeenCalledWith("kroger_price_cache");
  expect(upsert).toHaveBeenCalledTimes(1);
  expect(upsert).toHaveBeenCalledWith(
    [
      expect.objectContaining({ location_id: store, query: "oats", upc: "123", price_cents: 250 }),
      expect.objectContaining({ location_id: store, query: "rice", product_id: null }),
    ],
    { onConflict: "location_id,query" },
  );
  expect(prices.get("oats")?.priceCents).toBe(250);
  expect(prices.get("rice")).toBeNull();
});
it("serves fresh cache hits using only the signed-in read client", async () => {
  const { read, supabase } = clients();
  read.in.mockResolvedValueOnce({
    data: [
      { query: "rice", product_id: "1", upc: "123", price_cents: 100, fetched_at: new Date().toISOString() },
    ],
  });
  const prices = await lookupPricesForList({ supabase, locationId: store, queries: ["rice"] });
  expect(prices.get("rice")?.priceCents).toBe(100);
  expect(fetchProducts).not.toHaveBeenCalled();
  expect(writer).not.toHaveBeenCalled();
});
it("keeps live prices when the optional cache cannot be written", async () => {
  const { from, supabase } = clients();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  fetchProducts.mockResolvedValue({ data: [product] });
  writer.mockImplementationOnce(() => {
    throw new Error("unconfigured");
  });
  upsert.mockResolvedValueOnce({ error: { message: "unavailable" } });
  for (let i = 0; i < 2; i++) {
    const prices = await lookupPricesForList({
      supabase,
      locationId: store,
      queries: ["oats"],
      bypassCache: true,
    });
    expect(prices.get("oats")?.priceCents).toBe(250);
  }
  expect(from).not.toHaveBeenCalled();
});
