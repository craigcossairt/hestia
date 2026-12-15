export interface CookTimer {
  stepIndex: number;
  durationSec: number;
  remainingSec: number;
  endsAt: number | null;
  completed: boolean;
}

export function secondsLeft(timer: CookTimer, now: number): number {
  return timer.endsAt == null ? timer.remainingSec : Math.max(0, Math.ceil((timer.endsAt - now) / 1000));
}

export function toggleCookTimer(timers: CookTimer[], stepIndex: number, durationSec: number, now: number): CookTimer[] {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return timers;
  const current = timers.find((timer) => timer.stepIndex === stepIndex);
  const remaining = current ? secondsLeft(current, now) : durationSec;
  if (remaining <= 0) return timers;
  const next: CookTimer = {
    stepIndex, durationSec,
    remainingSec: remaining,
    endsAt: current?.endsAt != null ? null : now + remaining * 1000,
    completed: false,
  };
  return [...timers.filter((timer) => timer.stepIndex !== stepIndex), next].sort((a, b) => a.stepIndex - b.stepIndex);
}

export function settleCookTimers<T extends CookTimer>(timers: T[], now: number): T[] {
  if (!timers.some((timer) => timer.endsAt != null && timer.endsAt <= now)) return timers;
  return timers.map((timer) => timer.endsAt != null && timer.endsAt <= now
    ? { ...timer, endsAt: null, remainingSec: 0, completed: true }
    : timer);
}

export function parseCookTimers(raw: string | null): CookTimer[] {
  try {
    const value: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(value)) return [];
    return value.filter((timer): timer is CookTimer => timer != null &&
      Number.isInteger(timer.stepIndex) && timer.stepIndex >= 0 &&
      Number.isFinite(timer.durationSec) && timer.durationSec > 0 &&
      Number.isFinite(timer.remainingSec) && timer.remainingSec >= 0 &&
      (timer.endsAt === null || Number.isFinite(timer.endsAt)) &&
      typeof timer.completed === "boolean");
  } catch { return []; }
}
