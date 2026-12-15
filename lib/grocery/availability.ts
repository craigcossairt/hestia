import { canonicalize, displayQty } from "./units";
import { amount, measured } from "@/lib/recipes/amount";
import type { Ingredient } from "@/lib/types/database";
export type Stock = Pick<Ingredient, "name" | "qty" | "unit" | "package_size"> & {
  id?: string;
  expires_at?: string | null;
};
export type NeedState = "enough" | "short" | "check" | "optional" | "staple";
export type Readiness = { state: NeedState; label: string; short: number; used: number; key: string };
export type PantryPolicy = { neverShop?: string[]; staples?: string[] };

export function canonicalItem(item: Stock) {
  const part = canonicalize(item.name, item.unit || "each", Number(item.qty) || 0);
  const size = (
    item.package_size ||
    item.name.match(/\(\s*(\d+(?:\.\d+)?\s*(?:fl\s*oz|oz|g|kg|lb|ml|l))\s*\)/i)?.[1] ||
    ""
  )
    .toLowerCase()
    .replace(/\s/g, "");
  const key = JSON.stringify([
    part.name,
    part.category,
    ...(part.category === "package" ? [part.unit, size] : []),
  ]);
  const checkPack =
    part.category === "package" &&
    !size &&
    /^(can|box|bag|bottle|jar|carton|package|pack|container)$/.test(part.unit);
  return { ...part, size, key, checkPack };
}
export function isExcluded(name: string, list: string[]) {
  const lower = " " + name.trim().toLowerCase() + " ";
  return list.some((value) => {
    const word = canonicalize(value, "each", 1).name;
    return (
      !!word &&
      (word === name ||
        ((word === "water" || word === "ice") &&
          [
            "ice water",
            "spring water",
            "cold water",
            "hot water",
            "filtered water",
            "warm water",
            "boiling water",
          ].includes(name) &&
          lower.includes(" " + word + " ")))
    );
  });
}
export function stockIndex(pantry: Stock[]) {
  const stock = new Map<string, number>(),
    names = new Set<string>();
  for (const i of pantry) {
    if (!(i.qty > 0)) continue;
    const c = canonicalItem(i);
    stock.set(c.key, (stock.get(c.key) ?? 0) + c.baseQty);
    names.add(c.name);
  }
  return { stock, names };
}

// Allocate each pantry unit once across all ingredient rows, including repeats.
export function availability(items: Ingredient[], pantry: Stock[], policy: PantryPolicy = {}): Readiness[] {
  const { stock, names } = stockIndex(pantry);
  return items.map((item) => {
    const { name, baseQty, key, category, unit, checkPack } = canonicalItem(item);
    const have = stock.get(key) ?? 0;
    const state = (state: NeedState, label: string, short = 0, used = 0) => ({
      state,
      label,
      short,
      used,
      key,
    });
    if (item.optional) return state("optional", "Optional");
    if (isExcluded(name, policy.neverShop ?? [])) return state("staple", "Excluded from Shop");
    if (!measured(item)) return state("check", "Check amount");
    if (!names.has(name) && isExcluded(name, policy.staples ?? [])) return state("staple", "Usually stocked");
    if (checkPack) return state("check", "Check package size", baseQty);
    const compatible = stock.has(key);
    const used = Math.min(have, baseQty);
    if (compatible) stock.set(key, Math.max(0, have - baseQty));
    const short = baseQty - used;
    if (short < 1e-7) return state("enough", "Enough", 0, used);
    if (!compatible && names.has(name)) {
      return state("check", "Check package or unit", short, used);
    }
    const missing = displayQty(category, short, { unitHint: unit, name });
    return state(
      "short",
      "Short by " + amount({ ...missing, name, package_size: item.package_size }),
      short,
      used,
    );
  });
}
