// This is an opt-in, device-local log. No user data, paths, browser IDs,
// network calls or exception strings belong in a sample.
export const metrics = {
  "recipe-document": "Recipe · full load",
  "recipe-link": "Recipe · in-app navigation",
  "first-dialog": "First dialog",
  "read-import": "Import to first step",
  "change-step": "Change step",
  "timer-resume": "Open with timers",
  "trip-build": "Shopping · database and list",
  "trip-compute": "Shopping · computation",
  "import-missing": "No readable steps",
  "import-error": "Capture error",
  "save-error": "Batch save interrupted",
  "storage-error": "Couldn’t store progress",
  "page-error": "Browser error",
  LCP: "Largest contentful paint",
  INP: "Interaction to next paint",
  FCP: "First contentful paint",
  TTFB: "Time to first byte",
  CLS: "Cumulative layout shift",
} as const;
type Metric = keyof typeof metrics;
type Sample = [name: Metric, value: number];
type Mark = "import" | "recipe" | "click";
const key = "hestia:measurements";
const change = "hestia-observations";
export const validMetric = (name: string): name is Metric => Object.hasOwn(metrics, name);
export function parseSamples(raw: string | null): Sample[] {
  try {
    const list = JSON.parse(raw ?? "null");
    if (!Array.isArray(list)) return [];
    return list
      .filter(
        (it): it is Sample =>
          Array.isArray(it) &&
          it.length === 2 &&
          typeof it[0] === "string" &&
          validMetric(it[0]) &&
          Number.isFinite(it[1]) &&
          it[1] >= 0,
      )
      .slice(-150);
  } catch {
    return [];
  }
}
export function storedMeasurements() {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function update(value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    window.dispatchEvent(new Event(change));
    return true;
  } catch {
    return false;
  }
}
let enabled = false;
const marks = new Map<Mark, number>();
export function listening(value: boolean) {
  enabled = value;
  if (!value) marks.clear();
}
export function allowMeasurements(on: boolean) {
  const result = update(on ? "[]" : null);
  listening(on && result);
  return result;
}
export function observe(callback: () => void) {
  const storage = (e: StorageEvent) => {
    if (e.key === null || e.key === key) callback();
  };
  window.addEventListener("storage", storage);
  window.addEventListener(change, callback);
  window.addEventListener("hestia-offline-change", callback);
  return () => {
    window.removeEventListener("storage", storage);
    window.removeEventListener(change, callback);
    window.removeEventListener("hestia-offline-change", callback);
  };
}
export function note(name: Metric, value = 1) {
  if (!Number.isFinite(value) || value < 0 || !validMetric(name)) return;
  const raw = storedMeasurements();
  if (raw === null) return;
  const list = parseSamples(raw);
  list.push([name, Math.round(value * 1000) / 1000]);
  update(JSON.stringify(list.slice(-150)));
}
export function mark(name: Mark) {
  if (enabled) marks.set(name, performance.now());
}
export function consume(name: Mark) {
  const start = marks.get(name);
  marks.delete(name);
  return start;
}
export function painted(name: Metric, start: number | undefined) {
  if (start === undefined || (!enabled && storedMeasurements() === null)) return;
  requestAnimationFrame(() => requestAnimationFrame(() => note(name, performance.now() - start)));
}

export function changingStep() {
  if (enabled) painted("change-step", performance.now());
}
let seenDocument = false;
let dialogSeen = false;
export function openedRecipe(timers: boolean) {
  const linked = consume("recipe");
  const direct =
    !seenDocument &&
    /^\/recipes\/[^/]+(\/cook)?$/.test(
      new URL(performance.getEntriesByType("navigation")[0]?.name || location.href).pathname,
    );
  seenDocument = true;
  const started = linked ?? (direct ? 0 : undefined);
  if (started === undefined) return;
  painted(linked === undefined ? "recipe-document" : "recipe-link", started);
  if (timers) painted("timer-resume", started);
}
export function openingDialog() {
  if (!enabled || dialogSeen) return;
  const start = consume("click");
  if (start !== undefined && performance.now() - start < 30000) {
    dialogSeen = true;
    painted("first-dialog", start);
  }
}
export function summarize(samples: Sample[]) {
  return (Object.keys(metrics) as Metric[]).flatMap((name) => {
    const values = samples
      .filter((s) => s[0] === name)
      .map((s) => s[1])
      .sort((a, b) => a - b);
    const count = values.length;
    if (!count) return [];
    const median = (values[Math.floor(count / 2)] + values[Math.floor((count - 1) / 2)]) / 2;
    const typical =
      name.endsWith("-error") || name === "import-missing"
        ? "—"
        : name === "CLS"
          ? median.toFixed(3)
          : median.toFixed(1) + " ms";
    return [{ name: metrics[name], count, typical }];
  });
}
