import type { Ingredient } from "@/lib/types/database";

const fractions: [number, string][] = [
  [1 / 8, "⅛"],
  [1 / 4, "¼"],
  [1 / 3, "⅓"],
  [3 / 8, "⅜"],
  [1 / 2, "½"],
  [5 / 8, "⅝"],
  [2 / 3, "⅔"],
  [3 / 4, "¾"],
  [7 / 8, "⅞"],
];
export function quantity(value: number) {
  if (!Number.isFinite(value)) return "—";
  const sign = value < 0 ? "−" : "";
  const whole = Math.floor(Math.abs(value));
  const decimal = Math.abs(value) - whole;
  const fraction = fractions.find(([n]) => Math.abs(n - decimal) < 0.0005);
  if (fraction) return sign + (whole || "") + fraction[1];
  return value > 0 && value < 0.001 ? "<0.001" : String(Math.round(value * 1000) / 1000);
}

export function portionsLabel(count: number) {
  return quantity(count) + (count > 0 && count <= 1 ? " portion" : " portions");
}

export function measured(item: Ingredient) {
  return (!item.amount_kind || item.amount_kind === "exact") && Number.isFinite(item.qty) && item.qty > 0;
}

export function amount(item: Ingredient) {
  if (item.amount_kind === "as needed" || item.amount_kind === "to taste") return item.amount_kind;
  if (!(item.qty > 0) || !Number.isFinite(item.qty) || item.amount_kind === "unknown") return "Check amount";
  const value =
    quantity(item.qty) + (item.amount_kind === "range" && item.qty_max ? "–" + quantity(item.qty_max) : "");
  const plural =
    item.qty > 1 &&
    /^(cup|can|jar|package|pound|ounce|teaspoon|tablespoon|gallon|quart|pint|clove|sprig|slice|bottle|head|stick|bag|box|bunch|pinch)$/i.test(
      item.unit,
    );
  const unit =
    item.unit === "each" ? "" : " " + item.unit + (plural ? (/(?:x|ch)$/.test(item.unit) ? "es" : "s") : "");
  return value + unit + (item.package_size ? " (" + item.package_size + ")" : "");
}

// The authored values always remain the source of a new batch. Never chain
// conversions or round before allocating the final use of a divided ingredient.
export function scaleIngredients<T extends Ingredient>(
  ingredients: T[],
  target: number,
  source: number,
): T[] {
  if (!(target > 0 && source > 0) || target === source) return ingredients;
  return ingredients.map((item) => {
    if (!measured(item) && item.amount_kind !== "range") return item;
    return {
      ...item,
      qty: (item.qty * target) / source,
      ...(item.qty_max ? { qty_max: (item.qty_max * target) / source } : {}),
    };
  });
}
export function scalingWarnings(items: Ingredient[], factor: number) {
  if (factor === 1) return [];
  const warnings = [];
  const eggs = items.find(
    (i) =>
      /\beggs?\b/i.test(i.name) && !Number.isInteger(i.qty) && /^(each|large|small|medium)$/i.test(i.unit),
  );
  if (eggs) warnings.push("For part of an egg, beat it first and measure the share you need.");
  if (factor > 1) warnings.push("Check pan capacity. A larger batch may need more than one pan.");
  warnings.push(
    "Only linked amounts change in directions. Check other quantities against the scaled list. Times and temperatures stay as written.",
  );
  return warnings;
}
