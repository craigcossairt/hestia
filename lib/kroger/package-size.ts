import { canonicalize } from "@/lib/grocery/units";
import type { KrogerProductMatch } from "./products";

export type Line = {
  key: string;
  name: string;
  qty: number;
  unit: string;
  checked: boolean;
  review?: string;
};
export type Selection = {
  key: string;
  upc: string;
  quantity: number;
  description: string;
  size: string | null;
  price: number | null;
  checked: boolean;
};

// Compare like with like. A weight, volume or count can be measured. We
// cannot infer the density of flour or the size of an unlabelled can.
export function packageCount(line: Line, size: string | null) {
  if (!size || line.review || !(line.qty > 0)) return null;
  const parts = size
    .trim()
    .toLowerCase()
    .match(
      /^(\d+(?:\.\d+)?|\.\d+|\d+\/\d+)\s*(fl\s*oz|oz|lb[s]?|g|kg|ml|l|gal|qt|pt|count|ct|ea|each|dozen|doz)\.?$/,
    );
  if (!parts) return null;
  const [n, d = 1] = parts[1].split("/").map(Number);
  const pkg = canonicalize("", parts[2].replace(/^ct$/, "count").replace("floz", "fl oz"), n / d);
  const need = canonicalize("", line.unit, line.qty);
  if (!Number.isFinite(pkg.baseQty) || pkg.baseQty <= 0 || pkg.category !== need.category || need.name)
    return null;
  const count = Math.ceil(need.baseQty / pkg.baseQty - 1e-8);
  return count >= 1 && count <= 99 ? count : null;
}

export function reviewCart(lines: Line[], matches: Record<string, KrogerProductMatch | null>) {
  return lines.map((line) => {
    const match = matches[line.name.trim().toLowerCase()];
    const packs = packageCount(line, match?.sizeText ?? null);
    const price = match?.salePriceCents ?? match?.priceCents ?? null;
    const choice: Selection | null =
      match?.upc && /^\d{8,14}$/.test(match.upc) && match.description
        ? {
            key: line.key,
            upc: match.upc,
            price,
            description: match.description,
            size: match.sizeText,
            quantity: packs ?? 1,
            checked: line.checked,
          }
        : null;
    return { line, choice, packs, price };
  });
}
export function subtotal(selected: Selection[]) {
  return {
    packages: selected.reduce((n, i) => n + i.quantity, 0),
    missing: selected.filter((i) => i.price == null).length,
    cents: selected.reduce((n, i) => n + i.quantity * (i.price ?? 0), 0),
  };
}

export function confirmedItems(current: ReturnType<typeof reviewCart>, selected: Selection[]) {
  const seen = new Set<string>();
  const cart = new Map<string, number>();
  for (const next of selected) {
    const row = current.find((s) => s.line.key === next.key)?.choice;
    if (
      !row ||
      seen.has(next.key) ||
      next.checked !== row.checked ||
      next.price !== row.price ||
      next.size !== row.size ||
      next.upc !== row.upc ||
      next.description !== row.description ||
      !Number.isInteger(next.quantity) ||
      next.quantity < 1
    )
      return null;
    seen.add(next.key);
    const count = (cart.get(row.upc) ?? 0) + next.quantity;
    if (count > 99) return null;
    cart.set(row.upc, count);
  }
  return [...cart.entries()].map(([upc, quantity]) => ({ upc, quantity }));
}
