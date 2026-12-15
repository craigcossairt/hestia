// Keep range and per-side wording visible. Start with the first check time
// and combine only adjacent decreasing units in a single duration.
export function stepTimer(text: string): { timer_sec?: number; timer_note?: string } {
  const normalized = text.toLowerCase().replace(/[–—]/g, "-");
  const duration =
    /(\d+(?:\.\d+)?|\.\d+)(?:\s*(?:-|to)\s*(\d+(?:\.\d+)?))?\s*-?\s*(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b/g;
  let previous = Infinity,
    end = -1;
  const sequences: { seconds: number; range?: string }[] = [];
  for (const m of normalized.matchAll(duration)) {
    const factor = m[3][0] === "h" ? 3600 : m[3][0] === "m" ? 60 : 1;
    const seconds = Math.round(Math.min(Number(m[1]), Number(m[2] ?? m[1])) * factor);
    if (!seconds || !Number.isFinite(seconds)) continue;
    const join = factor < previous && end >= 0 && /^[\s,]*(?:and\s+)?$/.test(normalized.slice(end, m.index));
    if (!join) sequences.push({ seconds: 0 });
    const current = sequences[sequences.length - 1];
    current.seconds += seconds;
    if (m[2]) current.range = m[0];
    end = m.index + m[0].length;
    previous = factor;
  }
  const longest = sequences.sort((a, b) => b.seconds - a.seconds)[0];
  if (!longest || longest.seconds > 604800) return {};
  const notes = [
    longest.range ? "Check at the start of " + longest.range : "",
    /\b(?:per|each|a|on each) side\b/.test(normalized) ? "Per side · restart after turning" : "",
    sequences.length > 1 ? "Several times mentioned · check before starting" : "",
  ].filter(Boolean);
  return { timer_sec: longest.seconds, ...(notes.length ? { timer_note: notes.join(". ") } : {}) };
}
export function parseStepTimer(text: string): number | null {
  return stepTimer(text).timer_sec ?? null;
}
