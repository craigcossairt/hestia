import assert from "node:assert/strict";
import test from "node:test";
import { applyOfflineCheckoff, acknowledgeOfflineChanges, checkOfflineItem, setOfflineIdentity, getOfflineIdentity, saveOfflineShopping, purgeOfflineHouseholdData, readOfflineShopping, removeSavedList, syncOfflineShopping, timeChanges } from "../../public/offline-shopping-store.js";
test("an older sync completion never clears a newer checkoff", () => {
  const initial = { ownerId: "one", savedAt: "2026-11-06", revision: 0,
    items: [{ key: "milk", name: "Milk", qty: 1, unit: "carton", aisle: "dairy", checked: false }], queue: [] };
  const checked = applyOfflineCheckoff(initial, "milk", true);
  const unchecked = applyOfflineCheckoff(checked, "milk", false);
  const acknowledged = acknowledgeOfflineChanges(unchecked, checked.queue);
  assert.equal(acknowledged.items[0].checked, false);
  assert.equal(acknowledged.queue.length, 1);
  assert.equal(acknowledged.queue[0].revision, 2);
  assert.equal(acknowledgeOfflineChanges(acknowledged, unchecked.queue).queue.length, 0);
});

// Runs the real sync against a stand-in server and returns the times it was sent.
async function syncWith(options: { clock?: number; slow?: number; newer?: object[]; during?: () => void; duringClock?: () => void; slowReply?: number; slowSecondReply?: number; failFirst?: boolean; signedOutFirst?: boolean; noTime?: boolean; loseReply?: boolean }) {
  const kept = { now: Date.now, fetch: globalThis.fetch };
  const values = new Map<string, string>();
  const real = 1_800_000_000_000;
  let elapsed = 0;
  let answered = 0;
  let stored = { at: 0, checked: false };
  let sent: { key: string; at: number; checked: boolean }[] = [];
  Object.assign(globalThis, {
    window: new EventTarget(),
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
      removeItem: (key: string) => void values.delete(key),
      key: (index: number) => [...values.keys()][index] ?? null,
      get length() { return values.size; },
    },
    fetch: async (_url: string, init?: { body?: string }) => {
      elapsed += (options.loseReply && init?.body ? undefined : options.slow) ?? 100;
      const now = real + elapsed;
      elapsed += options.slowReply ?? 100;
      if (options.signedOutFirst && !init?.body) return new Response(null, { status: 401 });
      if (!init?.body) {
        answered = now - real;
        const interrupt = options.duringClock;
        options.duringClock = undefined;
        interrupt?.();
        return Response.json({ now });
      }
      sent = JSON.parse(init.body).changes;
      options.during?.();
      // Like the real server: never later than now, and the newest change wins.
      const at = Math.min(sent[0].at, now);
      if (at >= stored.at) stored = { at, checked: sent[0].checked };
      if (options.loseReply) {
        // The save went through. Another phone then unchecks the item.
        stored = { at: now + 1, checked: false };
        throw new TypeError("Failed to fetch");
      }
      if (options.failFirst) return new Response(null, { status: options.signedOutFirst ? 401 : 503 });
      return Response.json({ ok: true, newer: options.newer ?? [], skipped: [] });
    },
  });
  Date.now = () => real + elapsed + (options.clock ?? 0);
  try {
    setOfflineIdentity("one");
    const milk = { key: "milk", name: "Milk", qty: 1, unit: "carton", aisle: "dairy", checked: false };
    saveOfflineShopping("one", [milk], getOfflineIdentity().epoch, "2026-12-28");
    checkOfflineItem("milk", true);
    if (options.noTime) {
      const old = readOfflineShopping()!;
      const queue = old.queue.map(({ key, checked, revision }) => ({ key, checked, revision }));
      localStorage.setItem("hestia:offline-shopping:one", JSON.stringify({ ...old, queue }));
    }
    if (options.failFirst || options.loseReply) await assert.rejects(syncOfflineShopping());
    else await syncOfflineShopping();
    const off = (sent[0]?.at ?? NaN) - real;
    const latestPossible = answered;
    if (options.failFirst || options.loseReply) {
      Object.assign(options, { failFirst: false, loseReply: false, signedOutFirst: false, slowReply: 100 });
      await syncOfflineShopping();
    }
    if (options.slowSecondReply) {
      elapsed += 1000;
      options.slowReply = options.slowSecondReply;
      checkOfflineItem("milk", false);
      await syncOfflineShopping();
    }
    return { off, latestPossible, stored, sent, last: sent[0].at - real, saved: readOfflineShopping()! };
  } finally {
    Date.now = kept.now;
    globalThis.fetch = kept.fetch;
  }
}

test("a right clock keeps its checkoff times, however slow the connection", async () => {
  assert.equal((await syncWith({})).off, 0);
  assert.equal((await syncWith({ slow: 70_000 })).off, 0);
  assert.equal((await syncWith({ slowReply: 70_000 })).off, 0);
});

test("a wrong clock is corrected, even by less than a minute", async () => {
  for (const clock of [-30_000, 30_000, 7_200_000, -172_800_000])
    assert.ok(Math.abs((await syncWith({ clock })).off) <= 100);
});

test("a phone's later change is never sent with an earlier time", async () => {
  const { off, last } = await syncWith({ clock: -30_000, slowSecondReply: 70_000 });
  assert.ok(last >= off, `${last} is before ${off}`);
});

test("a change keeps its time when a failed save is sent again", async () => {
  const { off, last } = await syncWith({ clock: -30_000, slowReply: 70_000, failFirst: true });
  assert.equal(off, -30_000);
  assert.equal(last, off);
});

test("a change saved before times were recorded gets one time and keeps it", async () => {
  const { off, last, saved } = await syncWith({ noTime: true, failFirst: true });
  assert.ok(off >= 0 && off <= 1000);
  assert.equal(last, off);
  assert.equal(saved.lastSentAt! - 1_800_000_000_000, off);
});

test("a time is never later than the server's answer, so the server cannot move it on a retry", async () => {
  for (const noTime of [true, false]) {
    const { off, last, latestPossible } = await syncWith({ noTime, clock: -30_000, slow: 70_000, failFirst: true });
    assert.ok(off <= latestPossible, `${off} is after ${latestPossible}`);
    assert.equal(last, off);
  }
});

test("a retry after a lost reply does not overwrite another phone's newer checkoff", async () => {
  for (const noTime of [true, false])
    for (const clock of [0, -30_000, 30_000])
      for (const slow of [100, 70_000]) {
        const { stored } = await syncWith({ noTime, clock, slow, loseReply: true });
        assert.equal(stored.checked, false, JSON.stringify({ noTime, clock, slow }));
      }
});

test("a clock that could not be checked while signed out is checked again", async () => {
  const { last } = await syncWith({ clock: -30_000, failFirst: true, signedOutFirst: true });
  assert.ok(Math.abs(last) <= 100);
});

test("a clock set far ahead when an item was checked off counts as now", () => {
  const change = { key: "milk", checked: true, revision: 1, at: 9_000_000 };
  assert.equal(timeChanges([change], 0, 1000)[0].at, 1000);
});

test("a phone that syncs an older checkoff shows the newer one", async () => {
  const { saved } = await syncWith({ newer: [{ key: "milk", checked: false }] });
  assert.equal(saved.queue.length, 0);
  assert.equal(saved.items[0].checked, false);
});

test("a late reply does not undo a checkoff another tab made and synced", async () => {
  const { saved } = await syncWith({
    newer: [{ key: "milk", checked: false }],
    during: () => {
      checkOfflineItem("milk", true);
      const key = "hestia:offline-shopping:one";
      localStorage.setItem(key, JSON.stringify({ ...readOfflineShopping(), queue: [] }));
    },
  });
  assert.equal(saved.items[0].checked, true);
});

const saveBread = (ownerId: string) => {
  const bread = { key: "bread", name: "Bread", qty: 1, unit: "loaf", aisle: "bakery", checked: false };
  saveOfflineShopping(ownerId, [bread], getOfflineIdentity().epoch, "2026-12-28");
  checkOfflineItem("bread", true);
};

test("switching accounts during the clock check leaves the new account's checkoffs alone", async () => {
  const { sent } = await syncWith({
    failFirst: true,
    duringClock: () => {
      setOfflineIdentity("two");
      saveBread("two");
    },
  });
  assert.deepEqual(sent.map((change) => change.key), ["bread"]);
});

test("a list replaced during the clock check keeps and sends its own checkoffs", async () => {
  const { sent, saved } = await syncWith({
    duringClock: () => {
      removeSavedList();
      saveBread("one");
      // Saved in the same millisecond here, which cannot happen on a phone.
      const key = "hestia:offline-shopping:one";
      localStorage.setItem(key, JSON.stringify({ ...readOfflineShopping(), savedAt: "later" }));
    },
  });
  assert.deepEqual(sent.map((change) => change.key), ["bread"]);
  assert.equal(saved.queue.length, 0);
});

test("an in-flight save cannot restore a signed-out or replaced identity", () => {
  const entries = new Map<string, string>();
  const storage = {
    get length() { return entries.size; }, key: (index: number) => [...entries.keys()][index] ?? null,
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => { entries.set(key, value); },
    removeItem: (key: string) => { entries.delete(key); },
  };
  const oldStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  Object.defineProperty(globalThis, "window", { configurable: true, value: new EventTarget() });
  try {
    setOfflineIdentity("first-user");
    const before = getOfflineIdentity();
    purgeOfflineHouseholdData();
    assert.throws(() => saveOfflineShopping("first-user", [], before.epoch), /Account changed/);
    assert.equal(readOfflineShopping(), null);
    setOfflineIdentity("second-user");
    assert.throws(() => saveOfflineShopping("first-user", [], before.epoch), /Account changed/);
    // Even signing back into the same account cannot revive an earlier request.
    setOfflineIdentity("first-user");
    assert.throws(() => saveOfflineShopping("first-user", [], before.epoch), /Account changed/);
    saveOfflineShopping("first-user", [], getOfflineIdentity().epoch);
    assert.equal(readOfflineShopping()?.ownerId, "first-user");
  } finally {
    if (oldStorage) Object.defineProperty(globalThis, "localStorage", oldStorage); else Reflect.deleteProperty(globalThis, "localStorage");
    if (oldWindow) Object.defineProperty(globalThis, "window", oldWindow); else Reflect.deleteProperty(globalThis, "window");
  }
});
