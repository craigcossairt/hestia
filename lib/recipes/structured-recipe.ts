import { parse, parseFragment, type DefaultTreeAdapterMap } from "parse5";
import { blank, originalText, readYield, type Capture } from "./capture";
import { parseIngredientPaste } from "./parse-ingredient-line";
import { stepTimer } from "./parse-step-timer";
import type { Step } from "@/lib/types/database";

type Node = DefaultTreeAdapterMap["node"];
type Data = Record<string, unknown>;
function object(value: unknown): Data {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Data) : {};
}
function list(value: unknown): unknown[] {
  return value == null ? [] : Array.isArray(value) ? value : [value];
}
function tagged(node: Data, type: string) {
  return list(node["@type"]).some(
    (name) => typeof name === "string" && name.split(/[\/#]/).pop()?.toLowerCase() === type.toLowerCase(),
  );
}
function visible(root: Node) {
  const parts: string[] = [];
  const stack = [root];
  while (stack.length) {
    const n = stack.pop()!;
    if ("value" in n) parts.push(n.value);
    if (!("childNodes" in n) || ["script", "style", "noscript", "svg", "iframe"].includes(n.nodeName))
      continue;
    if (["li", "br", "p", "div", "h1", "h2", "h3"].includes(n.nodeName)) parts.push("\n");
    for (let i = n.childNodes.length - 1; i >= 0; i--) stack.push(n.childNodes[i]);
  }
  return parts
    .join(" ")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n\s*/g, "\n")
    .trim();
}
function clean(value: unknown) {
  const raw = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
  return /[<&]/.test(raw) ? visible(parseFragment(raw)) : raw;
}
function minutes(value: unknown) {
  const m = clean(value).match(/^P(?:(\d+)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+)S)?)?$/i);
  if (!m) return null;
  const n = Number(m[1] || 0) * 1440 + Number(m[2] || 0) * 60 + Number(m[3] || 0) + Number(m[4] || 0) / 60;
  return n > 0 ? Math.ceil(n) : null;
}
function nutrient(value: unknown, energy = false) {
  if (value == null) return null;
  const m = clean(value).match(/^(\d+(?:\.\d+)?)\s*(kcal|calories?|g|grams?)?$/i);
  if (!m || (m[2] && /^(?:g|grams?)$/i.test(m[2]) === energy)) return null;
  return Math.round(Number(m[1]));
}
function imageUrl(value: unknown, base: string) {
  const item = list(value)[0];
  const src = clean(object(item).url ?? object(item).contentUrl ?? item);
  if (!src) return null;
  try {
    const url = new URL(src, base);
    return /^https?:$/.test(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}
function recipeFrom(node: Data, byId: Map<string, Data>, url: string, ogImage: string | null): Capture {
  const steps: Step[] = [];
  const follow = (item: unknown) =>
    typeof object(item)["@id"] === "string" ? (byId.get(String(object(item)["@id"])) ?? item) : item;
  let visited = 0;
  const visit = (items: unknown, section = "", depth = 0) => {
    if (depth > 12 || steps.length >= 300) return;
    for (const item of list(items)) {
      if (steps.length >= 300 || ++visited > 4000) break;
      const data = object(follow(item));
      if (data.itemListElement || tagged(data, "HowToSection")) {
        visit(data.itemListElement ?? data.steps, clean(data.name) || section, depth + 1);
        continue;
      }
      const raw = clean(data.text ?? data.description ?? data.name ?? item);
      for (const text of raw
        .split(/\n+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 300 - steps.length)) {
        steps.push({ text, ...stepTimer(text), ...(section ? { section } : {}) });
      }
    }
  };
  visit(node.recipeInstructions);
  const lines = list(node.recipeIngredient ?? node.ingredients)
    .map((v) => clean(object(v).text ?? v))
    .filter(Boolean);
  const yields = list(node.recipeYield).map(clean).filter(Boolean);
  const yield_text = yields.join(" / ");
  const count = new Set(yields.map(readYield).filter((n) => n !== null));
  const nutrition = object(follow(node.nutrition));
  const prep_min = minutes(node.prepTime),
    cook_min = minutes(node.cookTime);
  const capture: Capture = {
    ...blank("url"),
    name: clean(node.name),
    source_url: url,
    image_url: imageUrl(node.image, url) ?? ogImage,
    ingredients: parseIngredientPaste(lines.join("\n")),
    steps,
    yield_text,
    servings: count.size === 1 ? [...count][0] : null,
    prep_min,
    cook_min,
    time_min: minutes(node.totalTime) ?? (prep_min && cook_min ? prep_min + cook_min : null),
    tags: list(node.recipeCategory).map(clean).filter(Boolean).slice(0, 6),
    kcal: nutrient(nutrition.calories, true),
    protein: nutrient(nutrition.proteinContent),
    carbs: nutrient(nutrition.carbohydrateContent),
    fat: nutrient(nutrition.fatContent),
  };
  capture.source_text = originalText(capture);
  if ([capture.kcal, capture.protein, capture.fat, capture.carbs].some((n) => n != null)) {
    capture.nutrition_source = "source";
    if (nutrition.servingSize) capture.source_text += "\nServing size · " + clean(nutrition.servingSize);
  }
  return capture;
}

// Ignore malformed scripts independently. Resolve local graph references
// without ever retrieving a second URL or evaluating page code.
export function extractRecipes(html: string, url: string) {
  const doc = parse(html);
  const stack: Node[] = [doc];
  const graphs: unknown[] = [];
  let ogImage: string | null = null;
  while (stack.length) {
    const element = stack.pop()!;
    if ("attrs" in element) {
      const attr = Object.fromEntries(element.attrs.map((a) => [a.name, a.value]));
      if (element.tagName === "meta" && attr.property === "og:image") ogImage = imageUrl(attr.content, url);
      if (
        element.tagName === "script" &&
        attr.type?.split(";")[0].trim().toLowerCase() === "application/ld+json"
      ) {
        const raw = element.childNodes.map((n) => ("value" in n ? n.value : "")).join("");
        try {
          graphs.push(JSON.parse(raw.trim()));
        } catch {
          /* Try the next structured script. */
        }
      }
    }
    if ("childNodes" in element)
      for (let i = element.childNodes.length - 1; i >= 0; i--) stack.push(element.childNodes[i]);
  }
  const nodes: Data[] = [],
    byId = new Map<string, Data>(),
    queue = graphs.slice();
  for (let i = 0; i < queue.length && i < 60000; i++) {
    const value = queue[i];
    if (value == null || typeof value !== "object") continue;
    if (Array.isArray(value)) {
      for (const child of value) queue.push(child);
      continue;
    }
    const data = object(value);
    if (typeof data["@id"] === "string" && Object.keys(data).length > 1) byId.set(data["@id"], data);
    if (tagged(data, "Recipe") && nodes.length < 40) nodes.push(data);
    for (const child of Object.values(data)) if (child && typeof child === "object") queue.push(child);
  }
  const unique = new Map<string, Capture>();
  for (const node of nodes) {
    const recipe = recipeFrom(node, byId, url, ogImage);
    if (recipe.ingredients.length || recipe.steps.length) unique.set(recipe.source_text, recipe);
  }
  return { recipes: [...unique.values()], text: visible(doc).slice(0, 48000), image: ogImage };
}
