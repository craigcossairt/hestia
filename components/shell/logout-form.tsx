"use client";
import { signOut } from "@/app/(auth)/login/actions";
import { purgeOfflineHouseholdData } from "@/public/offline-shopping-store.js";
export function LogoutForm({ children }: { children: React.ReactNode }) {
  return <form action={async () => {
    try { purgeOfflineHouseholdData(); } catch { /* Storage may already be disabled. */ }
    try { if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => key.startsWith("hestia-pages-")).map((key) => caches.delete(key)));
    } } catch { /* The service worker also removes legacy private caches on activation. */ }
    await signOut();
  }}>{children}</form>;
}
