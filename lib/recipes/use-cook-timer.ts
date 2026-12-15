"use client";

import { useEffect, useRef, useState } from "react";
import { secondsLeft, settleCookTimers, toggleCookTimer } from "./cook-timers";
import type { NamedTimer, Session } from "./cooking-session";
import type { Action } from "./flow";

async function notify(tag: string, name: string) {
  if ("vibrate" in navigator) navigator.vibrate([200, 100, 200]);
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration) await registration.showNotification("Timer finished", { body: name, tag });
    else new Notification("Timer finished", { body: name, tag });
  } catch {
    /* The timer stays visible until dismissed. */
  }
}
export function useCookTimer(session: Session, patch: (next: Partial<Session>) => void) {
  const [time, setTime] = useState(0);
  const notified = useRef(new Set<string>());
  const active = session.timers.some((t) => t.endsAt && t.endsAt > time);
  useEffect(() => {
    if (!active) return;
    const tick = () => setTime(Date.now());
    tick();
    const interval = setInterval(tick, 500);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [active]);
  useEffect(() => {
    const settled = settleCookTimers(session.timers, time);
    if (settled === session.timers) return;
    for (const timer of session.timers) {
      const tag = session.requestId + timer.stepId + timer.endsAt;
      if (timer.endsAt && timer.endsAt <= time && !notified.current.has(tag)) {
        notified.current.add(tag);
        void notify(tag, session.recipe.name + " · " + timer.name);
      }
    }
    patch({ timers: settled });
  }, [session.timers, session.requestId, session.recipe.name, time, patch]);
  function toggle(action: Action, seconds = action.step.timer_sec || 0) {
    const now = Date.now();
    const current = session.timers.find((t) => t.stepId === action.id);
    const others = session.timers.filter((t) => t.stepId !== action.id);
    const [updated] = toggleCookTimer(
      current ? [current] : [],
      action.number - 1,
      current?.durationSec ?? seconds,
      now,
    );
    if (!updated) return;
    const timer: NamedTimer = {
      ...updated,
      stepId: action.id,
      name: action.title || "Step " + action.number,
    };
    patch({ timers: [...others, timer].sort((a, b) => a.stepIndex - b.stepIndex) });
    setTime(now);
    if (typeof Notification !== "undefined" && Notification.permission === "default")
      Notification.requestPermission().catch(() => {});
  }
  return {
    toggle,
    reset: (id: string) => patch({ timers: session.timers.filter((t) => t.stepId !== id) }),
    timers: session.timers.map((t) => ({
      ...t,
      remaining: secondsLeft(t, time || session.updatedAt),
      running: t.endsAt !== null,
    })),
  };
}
export function useKeepAwake(enabled: boolean) {
  const [status, setStatus] = useState<"off" | "on" | "unavailable">("off");
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false,
      lock: WakeLockSentinel | undefined;
    const acquire = async () => {
      if (document.visibilityState !== "visible" || (lock && !lock.released)) return;
      try {
        const next = await navigator.wakeLock.request("screen");
        if (cancelled) {
          await next.release();
          return;
        }
        lock = next;
        setStatus("on");
        lock.addEventListener("release", () => {
          if (!cancelled) setStatus("off");
        });
      } catch {
        if (!cancelled) setStatus("unavailable");
      }
    };
    void acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", acquire);
      void lock?.release();
    };
  }, [enabled]);
  return enabled ? status : "off";
}
