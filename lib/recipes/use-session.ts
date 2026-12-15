"use client";
import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { getOfflineIdentity } from "@/public/offline-shopping-store.js";
import { parseSession, sessionKey, type Session } from "./cooking-session";

// Cache the shelf by account until a store notification. A ticking clock
// should never enumerate localStorage or decode every saved recipe.
const empty: Session[] = [];
let shelf: { ownerId: string; entries: Session[] } | null = null;
const observers = new Set<() => void>();
function changed() {
  shelf = null;
  for (const update of observers) update();
}
function observeSessions(callback: () => void) {
  if (!observers.size) {
    shelf = null;
    window.addEventListener("storage", changed);
    window.addEventListener("hestia-offline-change", changed);
    window.addEventListener("pageshow", changed);
  }
  observers.add(callback);
  return () => {
    observers.delete(callback);
    if (observers.size) return;
    window.removeEventListener("storage", changed);
    window.removeEventListener("hestia-offline-change", changed);
    window.removeEventListener("pageshow", changed);
    shelf = null;
  };
}
function read(ownerId: string, key: string) {
  try {
    if (getOfflineIdentity().ownerId !== ownerId) return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function saveSession(ownerId: string, key: string, value: Session | null) {
  try {
    if (getOfflineIdentity().ownerId !== ownerId) return false;
    if (value) localStorage.setItem(key, JSON.stringify(value));
    else localStorage.removeItem(key);
    window.dispatchEvent(new Event("hestia-offline-change"));
    return true;
  } catch {
    return false;
  }
}
function savedSessions(owner?: string): Session[] {
  try {
    const { ownerId } = getOfflineIdentity();
    if (!ownerId || (owner && owner !== ownerId)) return empty;
    if (shelf?.ownerId === ownerId) return shelf.entries;
    const entries: Session[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith("hestia:kitchen:1:" + ownerId + ":")) {
        const item = parseSession(localStorage.getItem(key), ownerId, key);
        if (item) entries.push(item);
      }
    }
    entries.sort((a, b) => b.updatedAt - a.updatedAt);
    shelf = { ownerId, entries };
    return entries;
  } catch {
    return empty;
  }
}
export function useSessions(owner?: string) {
  return useSyncExternalStore(
    observeSessions,
    () => savedSessions(owner),
    () => empty,
  );
}
export async function readerReady() {
  try {
    if (!("serviceWorker" in navigator)) return false;
    const worker = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000)),
    ]);
    if (!worker?.active) return false;
    const channel = new MessageChannel();
    return await new Promise<boolean>((resolve) => {
      const timeout = setTimeout(() => {
        channel.port1.close();
        resolve(false);
      }, 2500);
      channel.port1.onmessage = ({ data }) => {
        clearTimeout(timeout);
        channel.port1.close();
        resolve(data === true);
      };
      worker.active!.postMessage({ type: "check-reader" }, [channel.port2]);
    });
  } catch {
    return false;
  }
}
export function useSession(initial: Session) {
  const ownerId = initial.ownerId;
  const key = sessionKey(ownerId, initial.recipe.id, initial.slot?.id);
  const [inMemory, setInMemory] = useState<Session | null>(null);
  const raw = useSyncExternalStore(
    observeSessions,
    () => read(ownerId, key),
    () => null,
  );
  const restored = useMemo(() => parseSession(raw, ownerId, key), [raw, ownerId, key]);
  const session = inMemory ?? restored ?? initial;
  const patch = useCallback(
    (delta: Partial<Session>) => {
      // Read at interaction time as well. A second timer or a different tab can
      // have updated the session since this component last rendered.
      const current = inMemory ?? parseSession(read(ownerId, key), ownerId, key) ?? initial;
      const next = {
        ...current,
        requestId: current.requestId || crypto.randomUUID(),
        ...delta,
        updatedAt: Date.now(),
      };
      const persisted = saveSession(ownerId, key, next);
      setInMemory(persisted ? null : next);
      return { session: next, persisted };
    },
    [initial, inMemory, key, ownerId],
  );
  const reset = useCallback(() => {
    setInMemory(null);
    saveSession(ownerId, key, null);
  }, [ownerId, key]);
  return { session, patch, reset, volatile: !!inMemory, key };
}
