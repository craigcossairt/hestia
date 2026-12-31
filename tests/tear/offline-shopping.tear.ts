// Runs Hestia's real offline shopping sync in many orders: two phones on one
// account, going offline, checking items off, and reconnecting.
//
// Real code: public/offline-shopping-store.js and app/api/shop/offline/route.ts.
// Stand-ins: sign-in, the shopping list, and the database table (one upsert).
import { AsyncLocalStorage } from "node:async_hooks";
import { mock } from "bun:test";
import { assert, choice, host, knownBug, test, type Choice } from "@anomaly/tear/mbt";

const OWNER = "11111111-1111-4111-8111-111111111111";
const ORIGIN = "https://hestia.test";
const ITEMS = ["milk", "eggs"];
type Phone = "phone" | "tablet";
type Row = { item_key: string; checked: boolean };

let table = new Map<string, boolean>();
const db = {
  auth: { getUser: async () => ({ data: { user: { id: OWNER } } }) },
  from: () => ({
    upsert: async (rows: Row[]) => {
      for (const row of rows) table.set(row.item_key, row.checked);
      return { error: null };
    },
  }),
};
mock.module("next/cache", () => ({ revalidatePath: () => {} }));
mock.module("@/lib/supabase/server", () => ({ createClient: async () => db }));
mock.module("@/lib/http/app-origin", () => ({ appOrigin: () => ORIGIN }));
mock.module("@/lib/grocery/load-trip", () => ({
  refreshTrip: async () => ({ list: { sections: [{ items: ITEMS.map((key) => ({ key })) }] } }),
}));

const { POST } = await import("../../app/api/shop/offline/route");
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
const current = new AsyncLocalStorage<Phone>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  get: () => storage[current.getStore() ?? "phone"],
});
function on<T>(who: Phone, run: (store: Store) => T): T {
  return current.run(who, () => run(stores[who]));
}

type Act = { op: "check"; who: Phone; key: string; checked: boolean } | { op: "sync"; who: Phone };
type Snap = { server: Record<string, boolean>; pending: Record<Phone, number> };

const shopping = host<object, Act, null, Snap>({
  open() {
    table = new Map(ITEMS.map((key) => [key, false]));
    Object.assign(globalThis, {
      window: new EventTarget(),
      fetch: (path: string, init: RequestInit) =>
        POST(new Request(ORIGIN + path, { ...init, headers: { ...init.headers, origin: ORIGIN } }) as never),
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
    if (action.op === "check") on(action.who, (store) => store.checkOfflineItem(action.key, action.checked));
    else await on(action.who, (store) => store.syncOfflineShopping());
    return null;
  },
  observe: () => ({
    server: Object.fromEntries(table),
    pending: {
      phone: on("phone", (store) => store.readOfflineShopping()!.queue.length),
      tablet: on("tablet", (store) => store.readOfflineShopping()!.queue.length),
    },
  }),
});

type State = { latest: Record<string, { checked: boolean; by: Phone[] }> };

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
      ...ITEMS.flatMap((key) => [true, false].map((checked) => choice<Act>({ op: "check", who, key, checked }))),
    ]),
  act(w, action) {
    if (action.op === "check") {
      const by = w.state.latest[action.key]?.by ?? [];
      w.state.latest[action.key] = { checked: action.checked, by: [...new Set([...by, action.who])] };
    }
    w.hosts.shopping.send(action);
  },
  check(w) {
    const { server, pending } = w.snapshots.shopping;
    if (pending.phone || pending.tablet) return;
    for (const [key, { checked, by }] of Object.entries(w.state.latest)) {
      if (server[key] === checked) continue;
      // Known and not fixed yet: the server keeps whichever phone synced last,
      // not whichever checkoff was made last. Delete this line with the fix.
      if (by.length > 1) knownBug("late-sync-overwrites-newer-checkoff");
      assert(false, "own-checkoff-survives", `${key} is ${server[key]}, but was last set to ${checked}`);
    }
  },
});
