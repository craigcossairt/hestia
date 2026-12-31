// Shared by the app and its public offline shell. No HTML or auth tokens stored.
const OWNER_KEY = "hestia:offline-owner";
const PREFIX = "hestia:offline-shopping:";
const EPOCH_KEY = "hestia:offline-epoch";
export function getOfflineIdentity() {
  return { ownerId: localStorage.getItem(OWNER_KEY), epoch: localStorage.getItem(EPOCH_KEY) ?? "0" };
}
function advanceIdentityEpoch() {
  localStorage.setItem(EPOCH_KEY, String(Number(localStorage.getItem(EPOCH_KEY) ?? 0) + 1));
}
/** @typedef {{key:string,name:string,qty:number,unit:string,aisle:string,checked:boolean}} OfflineItem */
/** @typedef {{key:string,checked:boolean,revision:number,at?:number}} Change */
/** @typedef {{ownerId:string,from?:string,skipped?:string[],savedAt:string,revision:number,items:OfflineItem[],queue:Change[]}} Snapshot */

export function removeSavedList() {
  const owner = localStorage.getItem(OWNER_KEY);
  if (owner) localStorage.removeItem(PREFIX + owner);
  window.dispatchEvent(new Event("hestia-offline-change"));
}
export function purgeOfflineHouseholdData() {
  advanceIdentityEpoch();
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const key = localStorage.key(i);
    if (
      key &&
      (key.startsWith(PREFIX) ||
        key.startsWith("hestia:kitchen:") ||
        key.startsWith("hestia:cook-timers:") ||
        key === "hestia:measurements" ||
        key === "hestia:appearance" ||
        key === OWNER_KEY)
    )
      localStorage.removeItem(key);
  }
  window.dispatchEvent(new Event("hestia-offline-change"));
}
/** @param {string|null} ownerId */
export function setOfflineIdentity(ownerId) {
  const previous = localStorage.getItem(OWNER_KEY);
  if (previous && previous !== ownerId) purgeOfflineHouseholdData();
  if (ownerId && previous !== ownerId) {
    advanceIdentityEpoch();
    localStorage.setItem(OWNER_KEY, ownerId);
    window.dispatchEvent(new Event("hestia-offline-change"));
  }
}
/** @returns {Snapshot|null} */
export function readOfflineShopping() {
  const owner = localStorage.getItem(OWNER_KEY);
  if (!owner) return null;
  try {
    const snapshot = JSON.parse(localStorage.getItem(PREFIX + owner) || "null");
    if (
      !snapshot ||
      snapshot.ownerId !== owner ||
      !Array.isArray(snapshot.items) ||
      !Array.isArray(snapshot.queue)
    )
      return null;
    return snapshot;
  } catch {
    return null;
  }
}
/** @param {Snapshot} snapshot */
function write(snapshot) {
  if (localStorage.getItem(OWNER_KEY) !== snapshot.ownerId)
    throw new Error("Account changed. Reopen your shopping list.");
  localStorage.setItem(PREFIX + snapshot.ownerId, JSON.stringify(snapshot));
  window.dispatchEvent(new Event("hestia-offline-change"));
}
/** @param {string} ownerId @param {OfflineItem[]} items @param {string} expectedEpoch @param {string} [from] */
export function saveOfflineShopping(ownerId, items, expectedEpoch, from) {
  const identity = getOfflineIdentity();
  if (identity.ownerId !== ownerId || identity.epoch !== expectedEpoch)
    throw new Error("Account changed. Reopen your shopping list before saving.");
  const previous = readOfflineShopping();
  if (previous?.queue.length) throw new Error("Sync your pending checkoffs before replacing the saved list.");
  write({
    ownerId,
    from,
    savedAt: new Date().toISOString(),
    revision: previous?.revision ?? 0,
    items,
    queue: [],
  });
}
/** @param {Snapshot} snapshot @param {string} key @param {boolean} checked @param {number} [at] @returns {Snapshot} */
export function applyOfflineCheckoff(snapshot, key, checked, at = Date.now()) {
  if (!snapshot.items.some((item) => item.key === key))
    throw new Error("Item is no longer on the saved list.");
  const revision = snapshot.revision + 1;
  return {
    ...snapshot,
    revision,
    items: snapshot.items.map((item) => (item.key === key ? { ...item, checked } : item)),
    queue: [...snapshot.queue.filter((change) => change.key !== key), { key, checked, revision, at }],
  };
}
/** @param {Snapshot} current @param {Change[]} sent @returns {Snapshot} */
export function acknowledgeOfflineChanges(current, sent) {
  return {
    ...current,
    queue: current.queue.filter(
      (change) => !sent.some((done) => done.key === change.key && done.revision === change.revision),
    ),
  };
}
/** Another phone changed these later than this one did. @param {Snapshot} current @param {{key:string,checked:boolean}[]} newer @returns {Snapshot} */
export function applyNewerCheckoffs(current, newer) {
  const pending = new Set(current.queue.map((change) => change.key));
  const checks = new Map(newer.filter((row) => !pending.has(row.key)).map((row) => [row.key, row.checked]));
  return {
    ...current,
    items: current.items.map((item) => ({ ...item, checked: checks.get(item.key) ?? item.checked })),
  };
}
/** @param {string} key @param {boolean} checked */
export function checkOfflineItem(key, checked) {
  const snapshot = readOfflineShopping();
  if (!snapshot) throw new Error("Save a shopping list before going offline.");
  write(applyOfflineCheckoff(snapshot, key, checked));
}
let syncing = false;
export async function syncOfflineShopping() {
  if (syncing) return;
  const snapshot = readOfflineShopping();
  if (!snapshot) return;
  const identity = getOfflineIdentity();
  syncing = true;
  try {
    const response = await fetch("/api/shop/offline", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ownerId: snapshot.ownerId,
        from: snapshot.from,
        sentAt: Date.now(),
        changes: snapshot.queue.slice(0, 300),
      }),
      cache: "no-store",
    });
    const after = getOfflineIdentity();
    if (after.ownerId !== identity.ownerId || after.epoch !== identity.epoch)
      throw new Error("Account changed while syncing. Reopen your saved list.");
    if (response.status === 403 || response.status === 409) {
      purgeOfflineHouseholdData();
      throw new Error("The signed-in account changed. Save a new shopping list.");
    }
    if (response.status === 401) throw new Error("Sign in again to sync your saved checkoffs.");
    if (!response.ok) throw new Error("Could not sync. Your changes remain saved on this device.");
    const result = await response.json();
    const current = readOfflineShopping();
    if (
      current &&
      current.ownerId === snapshot.ownerId &&
      getOfflineIdentity().epoch === identity.epoch &&
      current.savedAt === snapshot.savedAt
    ) {
      const skipped = [...new Set([...(current.skipped ?? []), ...(result.skipped ?? [])])];
      const acknowledged = acknowledgeOfflineChanges(current, snapshot.queue.slice(0, 300));
      write({ ...applyNewerCheckoffs(acknowledged, result.newer ?? []), skipped });
    }
  } finally {
    syncing = false;
  }
  // A checkoff made while the request was in flight has a newer revision.
  // Drain it in a separate request rather than acknowledging it prematurely.
  if (readOfflineShopping()?.queue.length && navigator.onLine) await syncOfflineShopping();
}
