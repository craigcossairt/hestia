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
/** @typedef {{key:string,name:string,qty:number,unit:string,aisle:string,checked:boolean,revision?:number}} OfflineItem */
/** @typedef {{key:string,checked:boolean,revision:number,at?:number}} Change */
/** @typedef {{ownerId:string,from?:string,skipped?:string[],savedAt:string,revision:number,items:OfflineItem[],queue:Change[],lastSent?:{revision:number,at:number}}} Snapshot */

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
    lastSent: previous?.lastSent,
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
    items: snapshot.items.map((item) => (item.key === key ? { ...item, checked, revision } : item)),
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
/** Shows checkoffs another phone made later, unless this item changed again here since it was sent. @param {Snapshot} current @param {Change[]} sent @param {{key:string,checked:boolean}[]} newer @returns {Snapshot} */
export function applyNewerCheckoffs(current, sent, newer) {
  const checks = new Map(newer.map((row) => [row.key, row.checked]));
  const revisions = new Map(sent.map((change) => [change.key, change.revision]));
  return {
    ...current,
    items: current.items.map((item) =>
      checks.has(item.key) && (item.revision ?? 0) <= (revisions.get(item.key) ?? -1)
        ? { ...item, checked: checks.get(item.key) ?? item.checked }
        : item,
    ),
  };
}
/**
 * How far this device's clock is behind the server's. A right clock always reads
 * the server's time as between asking and hearing back, however slow the
 * connection is, so only a time outside that window needs a correction.
 * @param {number} asked @param {number} serverNow @param {number} heard
 */
export function clockError(asked, serverNow, heard) {
  if (serverNow >= asked && serverNow <= heard) return 0;
  return Math.round(serverNow - (asked + heard) / 2);
}
/**
 * Puts changes on the server's clock. Each sync measures the clock afresh, so a
 * change made after everything sent before never gets an earlier time than those.
 * @param {Change[]} sent @param {number} behind @param {number} now @param {{revision:number,at:number}} [lastSent] @returns {Change[]}
 */
export function timeChanges(sent, behind, now, lastSent) {
  return sent.map((change) => {
    if (change.at === undefined) return change;
    const floor = lastSent && change.revision > lastSent.revision ? lastSent.at : 0;
    return { ...change, at: Math.max(floor, Math.min(change.at + behind, now + behind)) };
  });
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
  const sent = snapshot.queue.slice(0, 300);
  syncing = true;
  try {
    let behind = 0;
    if (sent.length) {
      const asked = Date.now();
      const time = await fetch("/api/shop/offline", { cache: "no-store" });
      const heard = Date.now();
      // Signed out or a changed account: the save below reports it.
      if (time.ok) behind = clockError(asked, (await time.json()).now, heard);
      else if (time.status >= 500) throw new Error("Could not sync. Your changes remain saved on this device.");
    }
    const latest = readOfflineShopping();
    const changes = timeChanges(sent, behind, Date.now(), latest?.lastSent);
    // Kept before saving, because a save can succeed even if its reply is lost.
    if (latest && changes.length)
      write({
        ...latest,
        lastSent: {
          revision: Math.max(latest.lastSent?.revision ?? 0, ...changes.map((change) => change.revision)),
          at: Math.max(latest.lastSent?.at ?? 0, ...changes.map((change) => change.at ?? 0)),
        },
      });
    const response = await fetch("/api/shop/offline", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ownerId: snapshot.ownerId,
        from: snapshot.from,
        changes,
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
      const acknowledged = acknowledgeOfflineChanges(current, sent);
      write({ ...applyNewerCheckoffs(acknowledged, sent, result.newer ?? []), skipped });
    }
  } finally {
    syncing = false;
  }
  // A checkoff made while the request was in flight has a newer revision.
  // Drain it in a separate request rather than acknowledging it prematurely.
  if (readOfflineShopping()?.queue.length && navigator.onLine) await syncOfflineShopping();
}
