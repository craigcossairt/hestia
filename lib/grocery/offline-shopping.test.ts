import assert from "node:assert/strict";
import test from "node:test";
import { applyOfflineCheckoff, acknowledgeOfflineChanges, setOfflineIdentity, getOfflineIdentity, saveOfflineShopping, purgeOfflineHouseholdData, readOfflineShopping } from "../../public/offline-shopping-store.js";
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
