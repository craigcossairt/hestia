import type { Ingredient, RecipeOrigin, Step, NutritionSource } from "@/lib/types/database";
import { parseIngredientPaste } from "./parse-ingredient-line";
import { stepTimer } from "./parse-step-timer";
import { measured } from "./amount";

export type Capture = {
  name: string;
  origin: RecipeOrigin;
  source_url: string;
  source_text: string;
  original_photo?: string;
  image_url?: string | null;
  title_hint?: string;
  yield_text?: string;
  ingredients: Ingredient[];
  steps: Step[];
  tags: string[];
  tips?: string[];
  servings: number | null;
  time_min: number | null;
  prep_min: number | null;
  cook_min: number | null;
  kcal: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  nutrition_source: NutritionSource;
  family_modifications?: { member_name: string; notes: string }[];
};
export function blank(origin: RecipeOrigin = "manual"): Capture {
  return {
    name: "",
    origin,
    source_url: "",
    source_text: "",
    ingredients: [],
    steps: [],
    tags: [],
    servings: null,
    time_min: null,
    prep_min: null,
    cook_min: null,
    kcal: null,
    carbs: null,
    protein: null,
    fat: null,
    nutrition_source: "unknown",
  };
}
export function parseMethod(text: string) {
  let section: string | undefined;
  const steps: Step[] = [];
  for (const raw of text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)) {
    if (/^[^0-9].{0,100}:$/.test(raw)) {
      section = raw.slice(0, -1);
      continue;
    }
    const text = raw.replace(/^(?:(?:step\s+)?\d+[.):]\s+|[-•]\s+)/i, "");
    steps.push({ text, ...stepTimer(text), ...(section ? { section } : {}) });
  }
  return steps;
}

export function pastedRecipe(text: string) {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const start = lines.findIndex((l) => /^ingredients?\s*:?\s*$/i.test(l));
  const end = lines.findIndex((l) =>
    /^(method|directions?|steps?|preparation|instructions?|how to make it)\s*:?\s*$/i.test(l),
  );
  const head = start > 0 ? lines.slice(0, start).filter(Boolean) : [];
  const yieldText = lines.find((l) => /^(?:yield|makes?|serves?|servings?)\s*:?\s*\d+/i.test(l)) ?? "";
  const servings = readYield(yieldText);
  return {
    ...blank("paste"),
    name: head[0] ?? "",
    source_text: text,
    yield_text: yieldText,
    servings,
    ingredients: parseIngredientPaste(
      lines
        .slice(start + 1, end === -1 ? lines.length : end)
        .filter((l) => l !== yieldText)
        .join("\n"),
    ),
    steps: end < 0 ? [] : parseMethod(lines.slice(end + 1).join("\n")),
  };
}
export function readYield(raw: string) {
  const text = raw.trim().replace(/^(?:serves?|servings?|yield|makes?)\s*:?\s*/i, "");
  const m = text.match(/^(\d+)(?:\.0+)?(?:\s+(?:adult\s+)?(?:portions?|people|servings?))?$/i);
  return m && Number(m[1]) > 0 && Number(m[1]) <= 100 ? Number(m[1]) : null;
}
export function captureIssues(recipe: Capture) {
  const issues: string[] = [];
  if (!recipe.name.trim()) issues.push("Add a title.");
  if (!recipe.servings) issues.push("Confirm how many portions this makes.");
  if (!recipe.ingredients.length || recipe.ingredients.some((i) => !i.name.trim()))
    issues.push("Add or complete the ingredient list.");
  if (!recipe.steps.length || recipe.steps.some((s) => !s.text.trim()))
    issues.push("Add or complete the method.");
  const uncertain = recipe.ingredients.filter((i) => !measured(i));
  return { issues, uncertain };
}

export function originalText(capture: Capture) {
  return [
    capture.name,
    capture.yield_text ?? (capture.servings ? "Serves " + capture.servings : ""),
    "Ingredients",
    ...capture.ingredients.map(
      (i) => i.raw || [i.qty || "", i.unit === "each" ? "" : i.unit, i.name].filter(Boolean).join(" "),
    ),
    "Method",
    ...capture.steps.map((s) => (s.section ? s.section + " · " : "") + s.text),
  ]
    .filter(Boolean)
    .join("\n");
}

export function transcription(
  input: {
    name: string;
    servings: number | null;
    time_min: number | null;
    kcal: number | null;
    protein: number | null;
    fat: number | null;
    carbs: number | null;
    ingredients: (Ingredient & { raw: string })[];
    steps: Step[];
    tags: string[];
  },
  origin: "url" | "photo",
): Capture {
  const draft: Capture = {
    ...blank(origin),
    ...input,
    steps: input.steps.map((step) => ({ ...step, ...stepTimer(step.text) })),
    ingredients: input.ingredients.map((item) => {
      const line = parseIngredientPaste(item.raw || item.name)[0];
      return (
        line ?? {
          name: item.name,
          raw: item.raw,
          unit: item.unit || "each",
          qty: 0,
          amount_kind: "unknown" as const,
        }
      );
    }),
    nutrition_source: [input.kcal, input.protein, input.carbs, input.fat].some((n) => n != null)
      ? "source"
      : "unknown",
  };
  return { ...draft, source_text: originalText(draft) };
}
