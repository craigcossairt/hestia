import type { Ingredient, Step } from "@/lib/types/database";
import { canonicalize } from "@/lib/grocery/units";
import { amount, measured } from "./amount";
import { matchIngredientsInStep } from "./match-ingredients";

export type Line = Ingredient & { id: string };
export type Instruction = Step & { id: string };
export type Use = {
  ingredientId: string;
  kind: "all" | "quantity" | "fraction" | "remaining" | "phrase";
  value?: number;
  phrase?: string;
  /** A unique, reviewed amount in the original wording, e.g. "1 tbsp". */
  literal?: string;
};
export type FlowNode = {
  id: string;
  title: string;
  result: string;
  uses: Use[];
  inputs: string[];
  after: string[];
  minutes?: number;
  equipment?: string;
  unattended?: boolean;
};
export type Flow = { version: 1; reviewed: boolean; nodes: FlowNode[] };
export type Allocation = { use: Use; ingredient: Line; qty: number; label: string; remaining: number };
export type Action = FlowNode & {
  step: Instruction;
  number: number;
  text: string;
  allocations: Allocation[];
};
export type Resolved = {
  actions: Action[];
  issues: string[];
  totals: Record<string, number>;
  ready: boolean;
};
export const dependencies = (node: FlowNode) => Array.from(new Set([...node.inputs, ...node.after]));

export function identify<T extends Ingredient | Step>(items: T[], prefix: string) {
  return items.map((item, i) => ({ ...item, id: item.id || prefix + "-" + (i + 1) }));
}

export function suggestFlow(ingredients: Line[], steps: Instruction[]): Flow {
  const matched = steps.map((s) => matchIngredientsInStep(s.text, ingredients));
  const ambiguous =
    /\b(?:remaining|remainder|discard\w*|reserv\w*|divided|separately|half|part|either|or|rest of|some of)\b/i;
  const hasImplicitSplit = steps.some((s) => /\b(?:remaining|remainder|rest of)\b/i.test(s.text));
  return {
    version: 1,
    reviewed: false,
    nodes: steps.map((step, i) => ({
      id: step.id,
      title: "",
      result: "",
      after: i ? [steps[i - 1].id] : [],
      inputs: [],
      // Multiple mentions can mean a split or a prepared result. Let the cook
      // decide. Suggestions remain invisible in the cooking views until reviewed.
      uses: matched[i]
        .filter(
          (item) =>
            !hasImplicitSplit &&
            !ambiguous.test(step.text) &&
            !ambiguous.test(item.raw || item.name) &&
            matched.filter((group) => group.includes(item)).length === 1 &&
            measured(item),
        )
        .map((item) => ({ ingredientId: item.id!, kind: "all" as const })),
    })),
  };
}

// A quoted token is editable only when it is a complete food measure.
// For counts, require the following ingredient name so oven and pan numbers
// cannot be changed simply because the number is unique in this direction.
function measureReference(text: string, at: number, literal: string, item: Ingredient) {
  const m = literal.match(/^(\d+(?:\s+\d+\/\d+|[./]\d+|[½⅓⅔¼¾⅛⅜⅝⅞])?|[½⅓⅔¼¾⅛⅜⅝⅞])\s*([a-z ]*)$/i);
  if (!m) return false;
  const unit = m[2].trim();
  const next = text
    .slice(at + literal.length)
    .trimStart()
    .toLowerCase();
  if (
    /^[\d/.°×"″-]|^(?:degrees?|fahrenheit|celsius|minutes?|mins?|sec(?:ond)?s?|hr?s?|hours?|days?|inch(?:es)?|cm|mm|x|[cf])\b/i.test(
      next,
    )
  )
    return false;
  if (!unit) return item.unit === "each" && next.startsWith(item.name.toLowerCase());
  const actual = canonicalize(item.name, unit, 1);
  const expected = canonicalize(item.name, item.unit, 1);
  return (
    actual.category === expected.category &&
    actual.name === expected.name &&
    actual.baseQty === expected.baseQty &&
    (actual.category !== "package" || actual.unit === expected.unit)
  );
}

export function resolveFlow(
  flow: Flow | null,
  ingredients: Line[],
  steps: Instruction[],
  scale = 1,
): Resolved {
  const issues: string[] = [];
  const byId = new Map(ingredients.map((i) => [i.id, i]));
  const position = new Map(steps.map((s, i) => [s.id, i]));
  const nodes = new Map((flow?.nodes ?? []).map((n) => [n.id, n]));
  const totals: Record<string, number> = Object.create(null);
  const phrases = new Set<string>();
  const used = new Set<string>();
  if (steps.length === 0 || !ingredients.length) issues.push("Add ingredients and a method.");
  if (position.size !== steps.length || byId.size !== ingredients.length)
    issues.push("Duplicate ingredient or instruction. Reopen the editor.");
  if (flow && (nodes.size !== flow.nodes.length || [...nodes.keys()].some((id) => !position.has(id))))
    issues.push("A step was removed or duplicated. Rebuild the draft.");
  const actions: Action[] = steps.map((step, i) => {
    const node = nodes.get(step.id);
    const number = i + 1;
    const warn = (what: string) => issues.push(`Step ${number} · ${what}`);
    const basic: Action = {
      id: step.id,
      step,
      number,
      text: step.text,
      title: "",
      result: "",
      inputs: [],
      after: [],
      allocations: [],
      uses: [],
    };
    if (!node) {
      if (flow) warn("Add step links.");
      return basic;
    }
    // Any cycle has at least one non-earlier edge, including a self-loop.
    for (const dep of dependencies(node)) {
      if (!position.has(dep)) warn("A prerequisite is missing.");
      else if (position.get(dep)! >= i) warn("A prerequisite must come earlier. Check for loops.");
    }
    const seen = new Set<string>();
    const replacements: { at: number; end: number; label: string }[] = [];
    const allocations: Allocation[] = [];
    for (const use of node.uses) {
      const item = byId.get(use.ingredientId);
      if (!item) {
        warn("An ingredient is no longer in the list.");
        continue;
      }
      if (seen.has(item.id)) {
        warn(`Combine repeated uses of ${item.name} in this step.`);
        continue;
      }
      seen.add(item.id);
      used.add(item.id);
      let qty = item.qty;
      const assigned = totals[item.id] ?? 0;
      switch (use.kind) {
        case "quantity":
          qty = use.value ?? 0;
          break;
        case "fraction":
          qty = item.qty * (use.value ?? 0);
          break;
        case "remaining":
          qty = Math.max(0, item.qty - assigned);
          break;
        case "phrase":
          if (!use.phrase?.trim()) warn(`Describe how much ${item.name} to use.`);
          phrases.add(item.id);
          qty = 0;
          break;
        case "all":
          break;
        default:
          warn("Choose a valid amount.");
      }
      if (use.kind !== "phrase") {
        if (!measured(item)) warn(`Use wording for ${item.name} until its amount is confirmed.`);
        if (!Number.isFinite(qty) || qty <= 1e-9) warn(`Check the amount of ${item.name}.`);
        totals[item.id] = assigned + qty;
      }
      const label = use.kind === "phrase" ? use.phrase || "" : amount({ ...item, qty: qty * scale });
      allocations.push({
        use,
        ingredient: item,
        qty: qty * scale,
        label,
        remaining: Math.max(0, (item.qty - (totals[item.id] ?? 0)) * scale),
      });
      if (use.literal) {
        const literal = use.literal.trim();
        const at = step.text.indexOf(literal);
        const end = at + literal.length;
        if (
          !literal ||
          at < 0 ||
          !measureReference(step.text, at, literal, item) ||
          at !== step.text.lastIndexOf(literal) ||
          replacements.some((r) => r.at < end && at < r.end) ||
          /[\d./]/.test(step.text[at - 1] || "") ||
          /\d/.test(step.text[end] || "") ||
          /°|\b(?:min(?:ute)?s?|seconds?|hrs?|hours?|inch(?:es)?)\b/i.test(
            literal + " " + step.text.slice(end).trimStart().split(" ")[0],
          )
        ) {
          warn(`Link a unique amount of ${item.name} in the original direction.`);
        } else replacements.push({ at, end, label });
      }
    }
    let text = step.text;
    for (const r of replacements.sort((a, b) => b.at - a.at))
      text = text.slice(0, r.at) + r.label + text.slice(r.end);
    return { ...basic, ...node, text, allocations };
  });
  if (flow) {
    for (const item of ingredients) {
      if (!used.has(item.id)) {
        if (!item.optional) issues.push(`Link ${item.name} to a step.`);
      } else if (phrases.has(item.id)) {
        if (totals[item.id])
          issues.push(`Use either wording or measured amounts throughout for ${item.name}.`);
      } else if (measured(item) && Math.abs((totals[item.id] ?? 0) - item.qty) > 0.000001) {
        issues.push(`${item.name} is ${(totals[item.id] ?? 0) > item.qty ? "over" : "under"} allocated.`);
      }
    }
    const reachable = new Set<string>();
    const stack = steps.length ? [steps[steps.length - 1].id] : [];
    while (stack.length) {
      const id = stack.pop()!;
      const node = nodes.get(id);
      if (!node || reachable.has(id)) continue;
      reachable.add(id);
      stack.push(...dependencies(node));
    }
    for (const [id, i] of position)
      if (!reachable.has(id)) issues.push(`Connect step ${i + 1} to the finished dish.`);
  }
  const ready = !!flow?.reviewed && issues.length === 0;
  // Bad or unconfirmed maps must not leak wrong quantities into a cook.
  if (!ready && flow?.reviewed) return { ...resolveFlow(null, ingredients, steps, scale), issues, totals };
  return { actions, issues, totals, ready };
}
