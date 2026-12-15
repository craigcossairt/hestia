"use client";
import { useEffect } from "react";
import { setOfflineIdentity, purgeOfflineHouseholdData } from "@/public/offline-shopping-store.js";
export function OfflineIdentity({ userId }: { userId: string | null }) {
  useEffect(() => {
    try {
      if (!userId) {
        purgeOfflineHouseholdData();
        return;
      }
      setOfflineIdentity(userId);
      const root = document.documentElement;
      const save = () => {
        try {
          if (localStorage.getItem("hestia:offline-owner") !== userId) return;
          localStorage.setItem(
            "hestia:appearance",
            JSON.stringify({ theme: root.dataset.theme, accent: root.dataset.accent }),
          );
        } catch {
          /* System fallback */
        }
      };
      save();
      const watcher = new MutationObserver(save);
      watcher.observe(root, { attributes: true, attributeFilter: ["data-theme", "data-accent"] });
      return () => watcher.disconnect();
    } catch {
      /* Browser storage can be unavailable; the normal online app still works. */
    }
  }, [userId]);
  return null;
}
