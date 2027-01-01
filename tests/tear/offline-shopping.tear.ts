// Runs Hestia's real offline shopping sync in many orders: two phones on one
// account, going offline, checking items off, and reconnecting.
//
// Real code: public/offline-shopping-store.js and app/api/shop/offline/route.ts.
// Stand-ins: sign-in, the shopping list, the clock, and the database function
// (supabase/migrations/20261231000100_checkoff_order.sql, tested in
// scripts/test-checkoffs.sql).
import { AsyncLocalStorage } from "node:async_hooks";
import { mock } from "bun:test";
import { assert, choice, host, test, type Choice } from "@anomaly/tear/mbt";

const OWNER = "11111111-1111-4111-8111-111111111111";
const ORIGIN = "https://hestia.test";
const ITEMS = ["milk", "eggs"];
type Phone = "phone" | "tablet";
type Row = { key: string; checked: boolean; made_at: string };

let table = new Map<string, { checked: boolean; at: number }>();
// The next save by this phone goes through, but its reply never arrives.
const loseReply = { phone: false, tablet: false };
// One second passes per checkoff, so "made last" is never a tie.
let clock = 0;
const realNow = Date.now;
// The tablet's clock is 30 seconds slow, and every save takes 70 seconds to arrive.
const CLOCK_ERROR = { phone: 0, tablet: -30_000, server: 0, "slow save": 70_000 };
const db = {
  auth: { getUser: async () => ({ data: { user: { id: OWNER } } }) },
  rpc: async (_name: string, { p_changes }: { p_changes: Row[] }) => {
    for (const row of p_changes) {
      const at = Date.parse(row.made_at);
      if (at >= table.get(row.key)!.at) table.set(row.key, { checked: row.checked, at });
    }
    return { error: null, data: p_changes.map(({ key }) => ({ item_key: key, checked: table.get(key)!.checked })) };
  },
};
mock.module("next/cache", () => ({ revalidatePath: () => {} }));
mock.module("@/lib/supabase/server", () => ({ createClient: async () => db }));
mock.module("@/lib/http/app-origin", () => ({ appOrigin: () => ORIGIN }));
mock.module("@/lib/grocery/load-trip", () => ({
  refreshTrip: async () => ({ list: { sections: [{ items: ITEMS.map((key) => ({ key })) }] } }),
}));

const { GET, POST } = await import("../../app/api/shop/offline/route");
type Store = typeof import("../../public/offline-shopping-store.js");

class MemoryStorage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  key(index: number) { return [...this.map.keys()][index] ?? null; }
  getItem(key: string) { return this.map.get(key) ?? null; }
  setItem(key: string, value: string) { this.map.set(key, value); }
  removeItem(key: string) { this.map.delete(key); }
}

// Each phone needs its own copy of the module, because "syncing" lives in it.
const stores: Record<Phone, Store> = {
  phone: await import("../../public/offline-shopping-store.js?phone"),
  tablet: await import("../../public/offline-shopping-store.js?tablet"),
};
const storage: Record<Phone, MemoryStorage> = { phone: new MemoryStorage(), tablet: new MemoryStorage() };
// Both phones share this process, so "localStorage" follows whichever phone's
// code is running, including after it waits for the network.
const current = new AsyncLocalStorage<keyof typeof CLOCK_ERROR>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  get: () => storage[current.getStore() as Phone],
});
function on<T>(who: Phone, run: (store: Store) => T): T {
  return current.run(who, () => run(stores[who]));
}

type Act = { op: "check"; who: Phone; key: string; checked: boolean } | { op: "sync"; who: Phone; loseReply?: boolean };
type Snap = { server: Record<string, boolean>; pending: Record<Phone, number> };

const shopping = host<object, Act, null, Snap>({
  open() {
    table = new Map(ITEMS.map((key) => [key, { checked: false, at: 0 }]));
    clock = realNow();
    Object.assign(loseReply, { phone: false, tablet: false });
    Date.now = () => clock + CLOCK_ERROR[current.getStore() ?? "server"];
    Object.assign(globalThis, {
      window: new EventTarget(),
      fetch: (path: string, init: RequestInit) => {
        const request = new Request(ORIGIN + path, { ...init, headers: { ...init.headers, origin: ORIGIN } }) as never;
        if (init.method !== "POST") return current.run("server", () => GET(request));
        const who = current.getStore() as Phone;
        const lost = loseReply[who];
        loseReply[who] = false;
        return current.run("slow save", async () => {
          const response = await POST(request);
          if (lost) throw new TypeError("Failed to fetch");
          return response;
        });
      },
    });
    Object.defineProperty(globalThis.navigator, "onLine", { configurable: true, value: true });
    for (const who of ["phone", "tablet"] as const) {
      storage[who] = new MemoryStorage();
      on(who, (store) => {
        store.setOfflineIdentity(OWNER);
        const items = ITEMS.map((key) => ({ key, name: key, qty: 1, unit: "each", aisle: "other", checked: false }));
        store.saveOfflineShopping(OWNER, items, store.getOfflineIdentity().epoch, "2026-12-28");
      });
    }
    return {};
  },
  async act(_app, action) {
    if (action.op === "check") {
      clock += 1000;
      on(action.who, (store) => store.checkOfflineItem(action.key, action.checked));
    } else {
      loseReply[action.who] = action.loseReply ?? false;
      await on(action.who, (store) => store.syncOfflineShopping()).catch((error) => {
        if (error.message !== "Failed to fetch") throw error;
      });
    }
    return null;
  },
  observe: () => ({
    server: Object.fromEntries([...table].map(([key, row]) => [key, row.checked])),
    pending: {
      phone: on("phone", (store) => store.readOfflineShopping()!.queue.length),
      tablet: on("tablet", (store) => store.readOfflineShopping()!.queue.length),
    },
  }),
});

type State = { latest: Record<string, boolean> };

export default test<Act, State, { shopping: typeof shopping }>({
  id: "offline-shopping",
  description: "once every phone has synced, the list shows the most recent checkoff",
  maxSteps: 10,
  concurrency: 2, // check something off while a sync is still in flight
  hosts: { shopping },
  state: () => ({ latest: {} }),
  choices: () =>
    (["phone", "tablet"] as const).flatMap((who): Choice<Act>[] => [
      choice<Act>({ op: "sync", who }, 2),
      choice<Act>({ op: "sync", who, loseReply: true }),
      ...ITEMS.flatMap((key) => [true, false].map((checked) => choice<Act>({ op: "check", who, key, checked }))),
    ]),
  act(w, action) {
    if (action.op === "check") w.state.latest[action.key] = action.checked;
    w.hosts.shopping.send(action);
  },
  check(w) {
    const { server, pending } = w.snapshots.shopping;
    if (pending.phone || pending.tablet) return;
    for (const [key, checked] of Object.entries(w.state.latest))
      assert(server[key] === checked, "newest-checkoff-wins", `${key} is ${server[key]}, but was last set to ${checked}`);
  },
});
