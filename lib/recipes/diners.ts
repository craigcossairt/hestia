import type { FamilyMember } from "@/lib/family";

type Diet = {
  allergies?: string[] | null;
  dietary_restrictions?: string[] | null;
  disliked_foods?: string[] | null;
};
type Household = Diet & { family_json?: FamilyMember[] | null };
export type Diners = ReturnType<typeof selectDiners>;
export type Diner = { id: string; name: string };

export function selectDiners(profile: Household, selected?: string[]) {
  const people = [{ ...profile, id: "self" }, ...(profile.family_json ?? [])];
  const diners = selected ? people.filter((p) => selected.includes(p.id)) : people;
  if (!diners.length || (selected && selected.length !== diners.length)) {
    throw new Error("Your household changed. Refresh and choose who is eating.");
  }
  const combine = (key: keyof Diet) =>
    Array.from(
      new Set(
        diners.flatMap((p) =>
          (p[key] ?? []).flatMap((value) =>
            value
              .split(/[,;]/)
              .map((x) => x.trim())
              .filter(Boolean),
          ),
        ),
      ),
    );
  return {
    allergies: combine("allergies"),
    dietary_restrictions: combine("dietary_restrictions"),
    dislikes: combine("disliked_foods"),
  };
}

// Conservative word checks for common names, not a comprehensive ingredient
// database. Keep the original exclusion and never infer package safety.
const nuts = "almond|cashew|hazelnut|pecan|pistachio|walnut|macadamia|brazil nut|pine nut";
const milk = "milk|dairy|butter|whey|casein|cheese|yogurt|yoghurt|ghee|cream|parmesan|feta|mozzarella";
const shellfish = "shellfish|crustacean|crab|lobster|shrimp|prawn|crayfish|scallop|oyster|clam|mussel";
const fish = "fish|cod|anchovy|anchovies|salmon|tuna|haddock|tilapia|trout";
const meat = "beef|steak|poultry|pork|chicken|turkey|ham|sausage|bacon|lamb|gelatin|lard";
const plants = [meat, fish, shellfish].join("|");
const aliases: Record<string, string> = {
  nut: "nut|peanut|" + nuts,
  "tree nut": "tree nut|" + nuts,
  peanut: "peanut|groundnut|arachis",
  soy: "soy|soya|soybean|tofu|tempeh|edamame|miso|tamari",
  soybean: "soy|soya|tofu|tempeh|edamame|miso|tamari",
  wheat: "wheat|spelt|durum|semolina|farro|bulgur|couscous|seitan",
  gluten: "gluten|wheat|spelt|durum|semolina|rye|barley|farro|bulgur|couscous|seitan",
  milk,
  dairy: milk,
  lactose: milk,
  shellfish,
  fish,
  seafood: shellfish + "|" + fish,
  sesame: "sesame|tahini|benne",
  egg: "egg|mayonnaise|mayo|albumen|meringue",
  vegetarian: plants,
  vegan: [plants, milk, "egg|honey|mayonnaise"].join("|"),
  pescatarian: meat,
};
function normalize(value: string) {
  return value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\d]+/gu, " ")
    .trim();
}
export function conflicts(text: string, diners: Diners): string[] {
  // Keep recipe fields and punctuation separate. A "free" in the next
  // ingredient or sentence cannot turn an actual ingredient into a label.
  const phrases = text.split(/[,;:./!?\n]+/u).map((part) => " " + normalize(part) + " ");
  function mentions(word: string) {
    const needle = " " + word + " ";
    return phrases.some((phrase) => {
      for (let i = phrase.indexOf(needle); i >= 0; i = phrase.indexOf(needle, i + 1)) {
        // Ignore only this explicit "-free" description. A second mention,
        // a conflicting alias or a negated label must still raise a warning.
        if (!phrase.startsWith("free ", i + needle.length)) return true;
        if (/\b(?:not|never|isn t|aren t|non)(?: (?:strictly|fully|completely))?$/.test(phrase.slice(0, i)))
          return true;
      }
      return false;
    });
  }
  return [...diners.allergies, ...diners.dietary_restrictions].filter((original) => {
    const term = normalize(original)
      .replace(/^(no|avoid|allergic to|allergy to) /, "")
      .replace(/ (free|allergy|intolerance)$/, "");
    const base = term.replace(/s$/, "");
    if (!base) return false;
    const words = Object.hasOwn(aliases, base) ? aliases[base].split("|") : [];
    return [term, base, ...words].some((word) => mentions(word) || mentions(word + "s"));
  });
}

type Candidate = {
  name: string;
  ingredients: { name: string; raw?: string }[];
  steps: { text: string }[];
  tips?: string[];
  family_modifications?: { notes: string }[];
};
export function recipeConflicts(recipe: Candidate, diners: Diners) {
  return conflicts(
    [
      recipe.name,
      ...recipe.ingredients.flatMap((i) => [i.name, i.raw]),
      ...recipe.steps.map((s) => s.text),
      ...(recipe.tips ?? []),
      ...(recipe.family_modifications ?? []).map((n) => n.notes),
    ].join(" / "),
    diners,
  );
}
export function suggestionConflicts(output: unknown, diners: Diners) {
  // Generated family plates and prep timelines have nested text in tips,
  // portions and storage labels. Inspect the wording, not the property names.
  function words(value: unknown): string[] {
    if (typeof value === "string") return [value];
    if (value === null || typeof value !== "object") return [];
    return Object.values(value).flatMap(words);
  }
  return conflicts(words(output).join(" / "), diners);
}
export function planningConflict(meals: { recipe?: Candidate | null }[], profile: Household) {
  const diners = selectDiners(profile);
  for (const { recipe } of meals) {
    if (!recipe) continue;
    const matches = recipeConflicts(recipe, diners);
    if (matches.length)
      return `${recipe.name} mentions ${matches.join(", ")}. Check your household exclusions and try a different recipe.`;
  }
  return null;
}
export function filterSwaps<T extends { name: string; reason: string; qty_text: string }>(
  items: T[],
  diners: Diners,
) {
  return items.filter(
    (item) =>
      item.name.trim() && !conflicts([item.name, item.qty_text, item.reason].join(" "), diners).length,
  );
}
export const checkLabel =
  "Check ingredients, package labels and cross-contact before using a suggestion. Hestia can miss allergens and ambiguous ingredients.";
