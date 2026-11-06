"use client";
import { useState } from "react";
import { saveOfflineShopping, purgeOfflineHouseholdData, getOfflineIdentity } from "@/public/offline-shopping-store.js";
import { Btn, Body } from "@/components/ds";
interface Item { key: string; name: string; qty: number; unit: string; aisle: string; checked: boolean }
export function OfflineShoppingSave({ ownerId, items }: { ownerId: string; items: Item[] }) {
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  async function save() {
    setPending(true);
    try {
      const before = getOfflineIdentity();
      if (before.ownerId !== ownerId) throw new Error("Account changed. Reopen Shop before saving.");
      const identity = await fetch("/api/shop/offline", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ownerId, changes: [] }) });
      const after = getOfflineIdentity();
      if (after.ownerId !== before.ownerId || after.epoch !== before.epoch) throw new Error("Account changed while saving. Reopen Shop.");
      if (!identity.ok) {
        if ([401, 403, 409].includes(identity.status)) purgeOfflineHouseholdData();
        throw new Error("Reconnect and sign in to save your current shopping list.");
      }
      saveOfflineShopping(ownerId, items, before.epoch);
      setMessage("List saved on this device. Open the saved list to shop without a connection.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Unable to save on this device."); }
    finally { setPending(false); }
  }
  return <div className="rounded-card border border-ink-l p-4 flex flex-col gap-2">
    <div className="flex flex-wrap gap-3 items-center"><Btn variant="outline" size="sm" onClick={save} disabled={pending || !items.length}>{pending ? "Saving..." : "Save for offline"}</Btn>
      <a href="/offline-shopping.html" className="underline text-sm">Open saved list</a></div>
    <Body size="xs" dim>The saved list stays on this device until you delete it or sign out.</Body>
    <p role="status" className="text-sm">{message}</p>
  </div>;
}
