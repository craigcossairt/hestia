"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { parseCookTimers, secondsLeft, settleCookTimers, toggleCookTimer, type CookTimer } from "./cook-timers";

async function notifyTimerComplete(step: number) {
  if ("vibrate" in navigator) navigator.vibrate([200, 100, 200]);
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  const options = { body: `Step ${step + 1} is ready.`, tag: `cook-step-${step}` };
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration) await registration.showNotification("Timer finished", options);
    else new Notification("Timer finished", options);
  } catch { /* The persistent completed timer remains visible. */ }
}

/** Timers belong to the recipe session, independent of the displayed step. */
export function useCookTimer({ recipeId, stepIndex, timerSec }: {
  recipeId: string; stepIndex: number; timerSec: number | null | undefined;
}) {
  const key = `hestia:cook-timers:v2:${recipeId}`;
  const [timers, setTimers] = useState<CookTimer[]>([]);
  const [now, setNow] = useState(0);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const notified = useRef(new Set<number>());

  useEffect(() => {
    let stored: CookTimer[] = [];
    try { stored = parseCookTimers(localStorage.getItem(key)); } catch { /* Optional. */ }
    // Synchronize the external persisted timers after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTimers(settleCookTimers(stored, Date.now()));
    setNow(Date.now());
    setLoadedKey(key);
    notified.current.clear();
  }, [key]);

  useEffect(() => {
    if (loadedKey !== key) return;
    try { localStorage.setItem(key, JSON.stringify(timers)); } catch { /* Timers still run in memory. */ }
    for (const timer of timers) {
      if (!timer.completed) notified.current.delete(timer.stepIndex);
      else if (!notified.current.has(timer.stepIndex)) {
        notified.current.add(timer.stepIndex);
        void notifyTimerComplete(timer.stepIndex);
      }
    }
  }, [key, timers, loadedKey]);

  const hasRunning = timers.some((timer) => timer.endsAt != null);
  useEffect(() => {
    if (!hasRunning) return;
    const tick = () => {
      const timestamp = Date.now();
      setNow(timestamp);
      setTimers((value) => settleCookTimers(value, timestamp));
    };
    const interval = setInterval(tick, 500);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(interval); document.removeEventListener("visibilitychange", tick); };
  }, [hasRunning]);

  const toggleStep = useCallback((index: number, duration: number) => {
    const timestamp = Date.now();
    setNow(timestamp);
    setTimers((value) => toggleCookTimer(value, index, duration, timestamp));
    if (typeof Notification !== "undefined" && Notification.permission === "default") {
      Notification.requestPermission().catch(() => {});
    }
  }, []);
  const resetStep = useCallback((index: number) => {
    setTimers((value) => value.filter((timer) => timer.stepIndex !== index));
  }, []);
  const current = timers.find((timer) => timer.stepIndex === stepIndex);
  return {
    remaining: current ? secondsLeft(current, now) : timerSec && timerSec > 0 ? timerSec : null,
    running: current?.endsAt != null,
    toggle: () => toggleStep(stepIndex, timerSec ?? 0),
    reset: () => resetStep(stepIndex),
    timers: timers.map((timer) => ({ ...timer, remaining: secondsLeft(timer, now), running: timer.endsAt != null })),
    toggleStep, resetStep,
  };
}
