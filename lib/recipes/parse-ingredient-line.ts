// Parse a single pasted ingredient line into qty / unit / name.
// Handles unicode fractions (½, 1¾), vulgar fractions (1/2), and
// ranges (3–4) common in home-recipe copy/paste.

import { classifyAisle, type Aisle } from "@/lib/grocery/derive";

import type { Ingredient } from "@/lib/types/database";

export interface ParsedIngredient extends Ingredient {
  aisle?: Aisle;
}

function withAisle(row: Omit<ParsedIngredient, "aisle">): ParsedIngredient {
  return { ...row, aisle: classifyAisle(row.name) };
}

const UNICODE_FRACTION: Record<string, number> = {
  "½": 0.5,
  "⅓": 1 / 3,
  "⅔": 2 / 3,
  "¼": 0.25,
  "¾": 0.75,
  "⅛": 0.125,
  "⅜": 0.375,
  "⅝": 0.625,
  "⅞": 0.875,
};

const UNIT_ALIASES: Record<string, string> = {
  c: "cup",
  carton: "carton",
  cartons: "carton",
  jars: "jar",
  jar: "jar",
  packages: "package",
  box: "box",
  boxes: "box",
  pints: "pint",
  pint: "pint",
  quarts: "quart",
  quart: "quart",
  bag: "bag",
  bags: "bag",
  bunch: "bunch",
  bunches: "bunch",
  sprigs: "sprig",
  sprig: "sprig",
  heads: "head",
  head: "head",
  milliliters: "ml",
  kilograms: "kg",
  dozen: "dozen",
  bottle: "bottle",
  bottles: "bottle",
  "fl oz": "fl oz",
  cups: "cup",
  cup: "cup",
  tbsp: "tablespoon",
  tbs: "tablespoon",
  tablespoon: "tablespoon",
  tablespoons: "tablespoon",
  tsp: "teaspoon",
  teaspoon: "teaspoon",
  teaspoons: "teaspoon",
  oz: "ounce",
  ounce: "ounce",
  ounces: "ounce",
  lb: "pound",
  lbs: "pound",
  pound: "pound",
  pounds: "pound",
  g: "g",
  gram: "g",
  grams: "g",
  kg: "kg",
  ml: "ml",
  l: "l",
  liter: "l",
  litre: "l",
  stick: "stick",
  sticks: "stick",
  clove: "clove",
  cloves: "clove",
  large: "large",
  medium: "medium",
  small: "small",
  each: "each",
  ea: "each",
  can: "can",
  cans: "can",
  package: "package",
  pkg: "package",
  slice: "slice",
  slices: "slice",
  pinch: "pinch",
  pinches: "pinch",
};

const numberPattern = /^(?:(\d+)(?:\s+|-))?(\d+)\s*\/\s*(\d+)|^(\d*)\s*([½⅓⅔¼¾⅛⅜⅝⅞])|^(\d+(?:\.\d+)?|\.\d+)/;
export function leadingNumber(text: string) {
  const m = text.match(numberPattern);
  if (!m) return null;
  const n = m[6]
    ? Number(m[6])
    : m[5]
      ? Number(m[4] || 0) + UNICODE_FRACTION[m[5]]
      : Number(m[1] || 0) + Number(m[2]) / Number(m[3]);
  return Number.isFinite(n) && n > 0 ? { value: n, rest: text.slice(m[0].length) } : null;
}

export function parseIngredientLine(line: string): ParsedIngredient | null {
  const raw = line.trim();
  let text = raw
    .replace(/^[-•*]\s+/, "")
    .replace(/[–—−]/g, "-")
    .replace(/⁄/g, "/");
  if (!text) return null;
  const optional = /\boptional\b/i.test(text);
  if (optional) text = text.replace(/\s*,?\s*\(?optional\)?$/i, "").trim();
  const common = { raw, ...(optional ? { optional } : {}) };
  const qualitative = text.match(
    /(?:^|[,\s(]+)(to taste|as needed|as required|to serve|for serving|for garnish)\)?$/i,
  );
  if (qualitative) {
    const name = text.slice(0, qualitative.index).trim();
    if (name)
      return withAisle({
        ...common,
        name,
        qty: 0,
        unit: "each",
        amount_kind: /taste/i.test(qualitative[1]) ? "to taste" : "as needed",
      });
  }
  const unknown = () => withAisle({ ...common, name: text, qty: 0, unit: "each", amount_kind: "unknown" });
  text = text.replace(/^\(([\d.]+(?:\s*-\s*[\d.]+)?\s*(?:oz|g|kg|lb|ml))\)\s*/i, "$1 ");
  const first = leadingNumber(text);
  if (!first) return null;
  let rest = first.rest;
  let qty_max: number | undefined;
  const range = rest.match(/^\s*(?:-|to\b)\s*/i);
  if (range && /^\d|^[½⅓⅔¼¾⅛⅜⅝⅞]/.test(rest.slice(range[0].length))) {
    const upper = leadingNumber(rest.slice(range[0].length));
    if (!upper || upper.value <= first.value) return unknown();
    qty_max = upper.value;
    rest = upper.rest;
  }
  const attached = /^\S/.test(rest);
  rest = rest.trim();
  const pack = rest.match(
    /^(?:[x×]\s*)?\(?(\d+(?:\.\d+)?)[-\s]*(fl\s*oz|oz|g|kg|lb|ml|l)\)?\s+(?=cans?|jars?|packages?|bags?|bottles?|box(?:es)?|cartons?)/i,
  );
  const package_size = pack ? pack[1] + " " + pack[2].toLowerCase() : undefined;
  if (pack) rest = rest.slice(pack[0].length);
  let unit = "each";
  const token = rest.match(/^(fl\s+oz|[a-z]+)\.?(?:\s+|$)/i);
  const key = token?.[1].toLowerCase().replace(/\s+/g, " ");
  if (token && key && Object.hasOwn(UNIT_ALIASES, key)) {
    unit = UNIT_ALIASES[key];
    rest = rest
      .slice(token[0].length)
      .replace(/^of\s+/i, "")
      .trim();
  } else if (attached || /^[\d./-]/.test(rest)) return unknown();
  if (!rest || /^\s*(?:or|to)\b/i.test(rest)) return unknown();
  return withAisle({
    ...common,
    name: rest,
    unit,
    qty: first.value,
    ...(package_size ? { package_size } : {}),
    ...(qty_max ? { qty_max, amount_kind: "range" as const } : { amount_kind: "exact" as const }),
  });
}
export function parseIngredientPaste(blob: string): ParsedIngredient[] {
  let section: string | undefined;
  const rows: ParsedIngredient[] = [];
  for (const raw of blob
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)) {
    if (/^[^0-9].{0,100}:$/.test(raw)) {
      section = raw.slice(0, -1);
      continue;
    }
    const parsed =
      parseIngredientLine(raw) ?? withAisle({ name: raw, raw, unit: "each", qty: 0, amount_kind: "unknown" });
    rows.push({ ...parsed, ...(section ? { section } : {}) });
  }
  return rows;
}
