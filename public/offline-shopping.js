import { readOfflineShopping, checkOfflineItem, syncOfflineShopping, removeSavedList } from "./offline-shopping-store.js";
const status = document.getElementById("status");
const list = document.getElementById("items");
const date = document.getElementById("date");
const sync = document.getElementById("sync");
function render() {
  const snapshot = readOfflineShopping();
  const focused = document.activeElement?.id;
  list.replaceChildren();
  if (!snapshot) { status.textContent = "No saved list. Open Shop while online and choose Save for offline."; date.textContent = ""; sync.disabled = true; return; }
  date.textContent = `Saved ${new Date(snapshot.savedAt).toLocaleString()}`;
  status.textContent = `${navigator.onLine ? "Connected" : "Offline"}. ${snapshot.queue.length ? `${snapshot.queue.length} ${snapshot.queue.length === 1 ? 'checkoff' : 'checkoffs'} waiting to sync.` : "All checkoffs synced."}`;
  if(snapshot.skipped?.length) status.textContent="Some purchases changed or are no longer needed. Open Shop to review the current list. Skipped checkmarks stay here.";
  sync.disabled = !navigator.onLine;
  for (const item of snapshot.items) {
    const row = document.createElement("li");
    const label = document.createElement("label");
    const checkbox = document.createElement("input"); checkbox.type = "checkbox"; checkbox.checked = item.checked; checkbox.id = `item-${encodeURIComponent(item.key)}`;
    const name = document.createElement("span"); name.textContent = `${item.name} · ${item.qty} ${item.unit}${snapshot.skipped?.includes(item.key)?" · Review online":""}`;
    checkbox.addEventListener("change", () => {
      try { checkOfflineItem(item.key, checkbox.checked); if (navigator.onLine) void syncNow(); }
      catch (error) { status.textContent = error.message; }
    });
    label.append(checkbox, name); row.append(label); list.append(row);
  }
  if (focused) document.getElementById(focused)?.focus();
}
async function syncNow() {
  sync.disabled = true; status.textContent = "Syncing...";
  try { await syncOfflineShopping(); render(); }
  catch (error) { status.textContent = error.message || "Offline. Your checkoffs are saved on this device."; sync.disabled = !navigator.onLine; }
}
document.getElementById("remove").addEventListener("click", () => { if(readOfflineShopping()?.queue.length&&!confirm("Delete the saved list and pending checkmarks?"))return;removeSavedList(); render(); });
sync.addEventListener("click", syncNow);
window.addEventListener("online", syncNow);
window.addEventListener("offline", render);
window.addEventListener("storage", render);
window.addEventListener("hestia-offline-change", render);
render();
if (navigator.onLine) void syncNow();
