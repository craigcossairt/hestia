import { addDays, dateInTimeZone } from "@/lib/dates";
import { canonicalItem, availability, type Stock, type PantryPolicy } from "@/lib/grocery/availability";
import { conflicts, recipeConflicts, type Diners } from "@/lib/recipes/diners";
import type { Ingredient, Step } from "@/lib/types/database";
export type DinnerCandidate = {
  id: string;
  name: string;
  time_min: number | null;
  ingredients_json: Ingredient[];
  steps_json: Step[];
  cooks: number;
  rating: number;
  again: boolean | null;
  saved: boolean;
};
export type Suggestion = { id: string; name: string; reasons: string[] };
export function itemNames(text: string) {
  return [
    ...new Set(
      text
        .split(/[,\n]+/)
        .map((name) => canonicalItem({ name, qty: 1, unit: "each" }).name)
        .filter(Boolean),
    ),
  ].slice(0, 12);
}
export function dueSoon(items: Stock[], date: string, zone: string) {
  const through = addDays(date, 4);
  return items
    .filter(
      (i) =>
        i.qty > 0 &&
        i.expires_at &&
        dateInTimeZone(i.expires_at, zone) >= date &&
        dateInTimeZone(i.expires_at, zone) <= through,
    )
    .sort((a, b) => String(a.expires_at).localeCompare(String(b.expires_at)));
}

export function dinnerIdeas(
  candidates: DinnerCandidate[],
  stock: Stock[],
  policy: PantryPolicy,
  diners: Diners,
  date: string,
  zone: string,
  wanted: string[] = [],
  excluded: string[] = [],
): Suggestion[] {
  const soon = new Set(dueSoon(stock, date, zone).map((i) => canonicalItem(i).name));
  const rated: { score: number; dish: Suggestion }[] = [];
  const skip = new Set(excluded);
  for (const row of candidates) {
    const {
      id,
      name,
      cooks,
      again,
      rating,
      saved,
      time_min: minutes,
      ingredients_json: ingredients,
      steps_json: steps,
    } = row;
    if (skip.has(id) || again === false || (rating && rating <= 2) || !ingredients?.length || !steps?.length)
      continue;
    if (recipeConflicts({ name, ingredients, steps }, diners).length) continue;
    const words = [...new Set(ingredients.filter((i) => !i.optional).map((i) => canonicalItem(i).name))];
    const targets = wanted.filter((needle) =>
      words.some((word) => (" " + word + " ").includes(" " + needle + " ")),
    );
    if (wanted.length && !targets.length) continue;
    const levels = availability(ingredients, stock, policy);
    const short = new Set(levels.filter((i) => i.state === "short").map((i) => i.key)).size;
    const check = levels.filter((i) => i.state === "check" || i.state === "staple").length;
    const ready = levels.filter((i) => i.state === "enough").length;
    const due = words.find((word) => soon.has(word));
    const avoid = conflicts(name + " " + words.join(" "), {
      allergies: diners.dislikes,
      dietary_restrictions: [],
      dislikes: [],
    }).length;
    let score =
      targets.length * 20 +
      (due ? 10 : 0) +
      Math.min(cooks, 4) * 2 +
      (again ? 6 : 0) +
      (saved ? 2 : 0) +
      rating -
      avoid * 12;
    const reasons: string[] = [];
    if (targets.length) reasons.push("Uses " + targets.slice(0, 3).join(", "));
    if (due) reasons.push(due + " due soon");
    if (minutes) {
      reasons.push(minutes + " min");
      score += minutes <= 30 ? 3 : 0;
    }
    if (cooks)
      reasons.push(cooks === 1 ? "Made once" : cooks === 2 ? "Made twice" : "Made " + cooks + " times");
    else if (saved) reasons.push("Saved");
    if (!short && !check && ready) {
      reasons.push("Enough measured stock");
      score += 7;
    } else {
      if (short) reasons.push(short + " item" + (short === 1 ? "" : "s") + " short");
      if (check) reasons.push("Check " + check + " at home");
      score += Math.min(ready, 4) - Math.min(short, 8) - Math.min(check, 3);
    }
    rated.push({ score, dish: { id, name, reasons } });
  }
  const names = new Set<string>();
  return rated
    .sort((a, b) => b.score - a.score || a.dish.name.localeCompare(b.dish.name))
    .filter(({ dish }) => {
      const normalized = dish.name.trim().toLowerCase();
      if (names.has(normalized)) return false;
      names.add(normalized);
      return true;
    })
    .slice(0, 3)
    .map((s) => s.dish);
}
