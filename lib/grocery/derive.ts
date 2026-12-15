import { availability, canonicalItem, type Stock, type PantryPolicy } from "./availability";
import { amount } from "@/lib/recipes/amount";
import type { Ingredient } from "@/lib/types/database";
import { displayQty, type UnitCategory } from "@/lib/grocery/units";

export type Aisle = "household" | "produce" | "protein" | "dairy" | "pantry" | "frozen" | "spices" | "bakery";

export const AISLE_ORDER: Aisle[] = [
  "produce",
  "protein",
  "dairy",
  "bakery",
  "frozen",
  "pantry",
  "spices",
  "household",
];

export interface GroceryItem {
  key: string;
  name: string;
  qty: number;
  unit: string;
  aisle: Aisle;
  fromRecipes: string[];
  breakdown: string[];
  review?: string;
  changed: boolean;
  extraId?: string;
}

export interface DerivedGroceryList {
  sections: Array<{ aisle: Aisle; items: GroceryItem[] }>;
  total: number;
  excluded: string[];
  inPantry: number;
}

export interface PlanRowForDerive {
  id?: string;
  recipeName: string;
  ingredients: Ingredient[];
}

export function classifyAisle(name: string, hint?: string): Aisle {
  if (hint && (AISLE_ORDER as string[]).includes(hint)) return hint as Aisle;
  const n = name.toLowerCase();
  if (
    /(spinach|kale|tomato|onion|garlic|carrot|pepper|lettuce|cucumber|berr|apple|banana|lemon|lime|broccoli|zucchini|mushroom|avocado|herb|cilantro|parsley)/.test(
      n,
    )
  )
    return "produce";
  if (/(chicken|beef|pork|turkey|salmon|tuna|shrimp|fish|tofu|tempeh|egg|sausage|bacon)/.test(n))
    return "protein";
  if (/(milk|yogurt|cheese|butter|cream|kefir|cottage)/.test(n)) return "dairy";
  if (/(frozen|ice cream|peas)/.test(n)) return "frozen";
  if (/(bread|tortilla|bun|bagel|pita)/.test(n)) return "bakery";
  if (
    /(salt|pepper|cumin|paprika|cinnamon|oregano|thyme|basil|chili|powder|spice|seasoning|garlic powder|onion powder|nutmeg|turmeric)/.test(
      n,
    )
  )
    return "spices";
  return "pantry";
}

interface MergedEntry {
  name: string;
  category: UnitCategory;
  baseQty: number;
  used: number;
  preferredUnit: string;
  aisle: Aisle;
  fromRecipes: Set<string>;
  breakdown: string[];
  sources: string[];
  size: string;
  review?: string;
}

// A check belongs to this trip, this compatible unit, these commitments and
// this shortage. Moving a commitment keeps its identity. Changed demand
// never inherits an old check, including one arriving from an offline phone.
function signature(value: string) {
  let a = 2166136261,
    b = 5381;
  for (const ch of value) {
    const n = ch.codePointAt(0)!;
    a = Math.imul(a ^ n, 16777619);
    b = Math.imul(b, 33) ^ n;
  }
  return (a >>> 0).toString(36) + "-" + (b >>> 0).toString(36);
}

export function deriveGroceryList(
  args: PantryPolicy & {
    plan: PlanRowForDerive[];
    pantry: Stock[];
    overrides: Map<string, { checked: boolean }>;
    trip?: string;
  },
): DerivedGroceryList & { checked: Set<string> } {
  const entries = args.plan.flatMap((r) =>
    r.ingredients.map((item) => ({ item, recipe: r.recipeName, id: r.id ?? r.recipeName })),
  );
  const levels = availability(
    entries.map((e) => e.item),
    args.pantry,
    args,
  );
  const merged = new Map<string, MergedEntry>();
  const excluded: string[] = [];
  for (const [i, { item, recipe, id }] of entries.entries()) {
    const level = levels[i];
    if (
      level.state === "optional" ||
      level.state === "staple" ||
      (level.state === "check" && level.short === 0)
    ) {
      excluded.push(`${recipe} · ${item.raw || item.name} — ${level.label}`);
      continue;
    }
    const c = canonicalItem(item);
    const entry: MergedEntry = merged.get(c.key) ?? {
      name: c.name,
      category: c.category,
      baseQty: 0,
      used: 0,
      preferredUnit: c.unit,
      aisle: classifyAisle(c.name, item.aisle),
      fromRecipes: new Set(),
      breakdown: [],
      sources: [],
      size: c.size,
    };
    entry.baseQty += level.short;
    entry.used += level.used;
    entry.fromRecipes.add(recipe);
    entry.breakdown.push(`${recipe} needs ${amount(item)} ${item.name}`);
    entry.sources.push(id + "@" + c.baseQty.toFixed(6));
    if (level.state === "check") entry.review = level.label;
    merged.set(c.key, entry);
  }
  const grouped = new Map<Aisle, GroceryItem[]>(),
    checked = new Set<string>();
  let inPantry = 0;
  for (const [unitKey, item] of merged) {
    if (item.baseQty <= 1e-7) {
      inPantry++;
      continue;
    }
    const show = (q: number) =>
      displayQty(item.category, q, { unitHint: item.preferredUnit, name: item.name });
    const display = show(item.baseQty);
    if (item.used > 0) item.breakdown.push(`At home · ${amount({ ...show(item.used), name: item.name })}`);
    const base = `${args.trip ?? "preview"}:${signature(unitKey)}:`;
    const key = base + signature(JSON.stringify([item.baseQty.toFixed(6), item.sources.sort()]));
    if (args.overrides.get(key)?.checked) checked.add(key);
    const changed =
      !args.overrides.has(key) && [...args.overrides].some(([k, v]) => k.startsWith(base) && v.checked);
    const row: GroceryItem = {
      key,
      name: item.name + (item.size ? " (" + item.size + ")" : ""),
      qty: display.qty,
      unit: display.unit,
      aisle: item.aisle,
      fromRecipes: [...item.fromRecipes],
      breakdown: item.breakdown,
      review: item.review,
      changed,
    };
    const group = grouped.get(item.aisle) ?? [];
    group.push(row);
    grouped.set(item.aisle, group);
  }
  const sections = AISLE_ORDER.filter((k) => grouped.has(k)).map((aisle) => ({
    aisle,
    items: grouped.get(aisle)!.sort((a, b) => a.name.localeCompare(b.name)),
  }));
  return { sections, inPantry, checked, excluded, total: sections.reduce((n, s) => n + s.items.length, 0) };
}
