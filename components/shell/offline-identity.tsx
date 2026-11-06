"use client";
import { useEffect } from "react";
import { setOfflineIdentity, purgeOfflineHouseholdData } from "@/public/offline-shopping-store.js";
export function OfflineIdentity({ userId }: { userId: string | null }) {
  useEffect(() => {
    try { if (userId) setOfflineIdentity(userId); else purgeOfflineHouseholdData(); }
    catch { /* Browser storage can be unavailable; the normal online app still works. */ }
  }, [userId]);
  return null;
}
