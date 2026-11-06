// Calendar dates belong to the household; timestamps are stored in UTC.
export function normalizeTimeZone(value: unknown): string {
  if (typeof value !== "string") return "UTC";
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    return "UTC";
  }
}

export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const instant = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(instant.getTime()) && instant.toISOString().slice(0, 10) === value;
}

export function addDays(date: string, days: number): string {
  if (!isCalendarDate(date) || !Number.isInteger(days)) throw new Error("Invalid calendar date.");
  const instant = new Date(`${date}T00:00:00.000Z`);
  instant.setUTCDate(instant.getUTCDate() + days);
  return instant.toISOString().slice(0, 10);
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function parts(instant: Date | string | number, timeZone: string) {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: normalizeTimeZone(timeZone), year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
    });
    if (formatters.size > 200) formatters.clear();
    formatters.set(timeZone, formatter);
  }
  return Object.fromEntries(formatter.formatToParts(new Date(instant)).map(({ type, value }) => [type, value]));
}

export function dateInTimeZone(instant: Date | string | number, timeZone: string): string {
  const p = parts(instant, timeZone);
  return `${p.year}-${p.month}-${p.day}`;
}

export function timeInTimeZone(instant: Date | string | number, timeZone: string): string {
  const p = parts(instant, timeZone);
  return `${p.hour}:${p.minute}`;
}

// Repeated fall-back times choose the first occurrence. Nonexistent spring-forward
// times are rejected so a meal is never silently assigned to another local time.
export function localDateTimeToUtc(date: string, time: string, timeZone: string): string {
  if (!isCalendarDate(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    throw new Error("Choose a valid date and time.");
  }
  const wall = Date.parse(`${date}T${time}:00.000Z`);
  const offsets = new Set<number>();
  for (let hours = -48; hours <= 48; hours += 12) {
    const sample = wall + hours * 3_600_000;
    const p = parts(sample, timeZone);
    offsets.add(Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`) - sample);
  }
  const candidates = [...offsets].map((offset) => wall - offset).filter((candidate) =>
    dateInTimeZone(candidate, timeZone) === date && timeInTimeZone(candidate, timeZone) === time,
  ).sort((a, b) => a - b);
  if (!candidates.length) throw new Error("That time does not exist because the clocks change. Choose another time.");
  return new Date(candidates[0]).toISOString();
}

// Calendar boundaries may not have a 00:00 clock time (e.g. Havana).
// Find the first instant on or after the requested local date instead.
function startOfCalendarDay(date: string, timeZone: string): string {
  if (!isCalendarDate(date)) throw new Error("Invalid calendar date.");
  const nominal = Date.parse(date + "T00:00:00Z");
  let low = nominal - 36 * 3_600_000;
  let high = nominal + 36 * 3_600_000;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (dateInTimeZone(middle, timeZone) < date) low = middle + 1;
    else high = middle;
  }
  return new Date(low).toISOString();
}
export function dayBoundsUtc(date: string, timeZone: string): { start: string; end: string } {
  return { start: startOfCalendarDay(date, timeZone), end: startOfCalendarDay(addDays(date, 1), timeZone) };
}

export function mondayOfWeek(date: string): string {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, day === 0 ? -6 : 1 - day);
}
