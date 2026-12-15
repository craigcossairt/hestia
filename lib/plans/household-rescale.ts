// Household add/remove used to be handed to the meal-refine model as a
// free-text instruction ("Ariana was removed from the household"). That
// model can only delete plan entries or insert new ones. It cannot resize
// a recipe, so it listed every meal under `remove` and added nothing, and
// Apply deleted the week.
//
// Membership changes resize the recipes already on the plan. Servings and
// ingredient quantities move by the same factor, so per-serving macros stay
// honest and the grocery list shrinks or grows with the household. A
// `household-size:N` tag makes a second click a no-op instead of scaling
// again. The tag is appended after the meal-type tag so it does not become
// the recipe's visible label.

export interface HouseholdChange {
  kind: "added" | "removed";
  name: string;
}

const HOUSEHOLD_CHANGE =
  /^(.+?) was (added to|removed from) the household\.?$/i;

export function parseHouseholdChange(text: string): HouseholdChange | null {
  const match = text.trim().match(HOUSEHOLD_CHANGE);
  if (!match) return null;
  const name = match[1].trim();
  if (!name || name.length > 80) return null;
  return {
    kind: match[2].toLowerCase().startsWith("added") ? "added" : "removed",
    name,
  };
}

export function householdSizeTag(size: number): string {
  return `household-size:${size}`;
}

const HOUSEHOLD_SIZE_TAG = /^household-size:\d+$/;

export function alreadyScaledFor(
  tags: readonly string[] | null | undefined,
  size: number,
): boolean {
  return (tags ?? []).includes(householdSizeTag(size));
}

export function withHouseholdSizeTag(
  tags: readonly string[] | null | undefined,
  size: number,
): string[] {
  const kept = (tags ?? []).filter((tag) => !HOUSEHOLD_SIZE_TAG.test(tag));
  return [...kept, householdSizeTag(size)];
}

// Clones must drop `auto-generated`. That tag is part of a partial unique
// index on (owner, name, kcal, protein); a resized copy would collide with
// the original and the insert would fail.
export function tagsForScaledClone(
  tags: readonly string[] | null | undefined,
  size: number,
): string[] {
  const kept = (tags ?? []).filter(
    (tag) => tag !== "auto-generated" && !HOUSEHOLD_SIZE_TAG.test(tag),
  );
  return [...kept, householdSizeTag(size)];
}

export function scaledServings(
  current: number,
  previousSize: number,
  nextSize: number,
): number {
  const safeCurrent = Number.isFinite(current) && current > 0 ? current : 1;
  if (previousSize <= 0 || nextSize <= 0 || previousSize === nextSize) {
    return Math.max(1, Math.min(20, Math.round(safeCurrent)));
  }
  const next = Math.round((safeCurrent * nextSize) / previousSize);
  return Math.max(1, Math.min(20, next));
}

export function scaleQty(qty: number, factor: number): number {
  if (!Number.isFinite(qty) || qty <= 0 || factor === 1) return qty;
  const scaled = Math.round(qty * factor * 1000) / 1000;
  return scaled > 0 ? scaled : qty;
}

export function scaleIngredients<T extends { qty: number }>(
  ingredients: T[],
  factor: number,
): T[] {
  if (factor === 1) return ingredients;
  return ingredients.map((ingredient) => ({
    ...ingredient,
    qty: scaleQty(ingredient.qty, factor),
  }));
}

export interface MemberNote {
  member_name: string;
  notes: string;
}

export function notesWithoutMember(notes: unknown, name: string): MemberNote[] {
  if (!Array.isArray(notes)) return [];
  const target = name.trim().toLowerCase();
  const kept: MemberNote[] = [];
  for (const note of notes) {
    if (!note || typeof note !== "object") continue;
    const member = String(
      (note as { member_name?: unknown }).member_name ?? "",
    ).trim();
    const text = String((note as { notes?: unknown }).notes ?? "").trim();
    if (!member || member.toLowerCase() === target) continue;
    kept.push({ member_name: member, notes: text });
  }
  return kept;
}

export function rescaleRecipeBatch<T extends { qty: number }>(input: {
  servings: number;
  ingredients: T[];
  familyNotes: unknown;
  previousSize: number;
  nextSize: number;
  removedMemberName: string | null;
}): {
  servings: number;
  ingredients: T[];
  familyNotes: unknown;
  changed: boolean;
} {
  const servings = scaledServings(
    input.servings,
    input.previousSize,
    input.nextSize,
  );
  const currentServings =
    Number.isFinite(input.servings) && input.servings > 0 ? input.servings : 1;
  const factor = servings / currentServings;
  const ingredients = scaleIngredients(input.ingredients, factor);
  const familyNotes = input.removedMemberName
    ? notesWithoutMember(input.familyNotes, input.removedMemberName)
    : input.familyNotes;
  const notesChanged = input.removedMemberName
    ? JSON.stringify(familyNotes) !== JSON.stringify(input.familyNotes ?? [])
    : false;
  const changed = servings !== currentServings || notesChanged;
  return { servings, ingredients, familyNotes, changed };
}

// Owned recipes that only appear on upcoming planned slots can be edited
// in place. Anything else (a seed recipe, or a recipe a past/logged slot
// still points at) is copied so history keeps the old batch.
export function decideRecipeWrite(args: {
  ownerId: string | null;
  userId: string;
  usedOutsideUpcoming: boolean;
}): "update" | "clone" {
  if (args.ownerId !== args.userId) return "clone";
  if (args.usedOutsideUpcoming) return "clone";
  return "update";
}

export function describeResize(result: {
  mealsKept: number;
  recipesScaled: number;
  householdSize: number;
}): string {
  if (result.mealsKept === 0) {
    return "No upcoming meals to resize.";
  }
  const meals = result.mealsKept === 1 ? "1 meal" : `${result.mealsKept} meals`;
  const people =
    result.householdSize === 1 ? "1 person" : `${result.householdSize} people`;
  if (result.recipesScaled === 0) {
    return `Kept ${meals}. They were already sized for ${people}.`;
  }
  const recipes =
    result.recipesScaled === 1 ? "1 recipe" : `${result.recipesScaled} recipes`;
  return `Kept ${meals}. Resized ${recipes} for ${people}.`;
}

// A refine diff that deletes a week-sized chunk and inserts nothing is how
// the household bug destroyed the plan. One slot across seven days is 7
// removals; 8 or more with an empty `add` list is a wipe. An explicit
// "clear the week" / "remove all meals" still goes through.
export function requestExplicitlyClearsPlan(request: string): boolean {
  if (parseHouseholdChange(request)) return false;
  const text = request.trim().toLowerCase();
  const verb = /\b(clear|wipe|empty|delete|remove|drop|erase)\b/.test(text);
  const scope =
    /\b(all|every|entire|whole)\b/.test(text) ||
    /\b(the|this|my)\s+(week|plan|meals)\b/.test(text);
  return verb && scope;
}

export function refineDiffWipesPlan(args: {
  userRequest: string;
  removeCount: number;
  addCount: number;
}): { refuse: boolean; message: string | null } {
  const request = args.userRequest.trim();
  if (parseHouseholdChange(request) && (args.removeCount > 0 || args.addCount > 0)) {
    return {
      refuse: true,
      message:
        "Changing the household resizes the recipes already on the plan. It does not replace those meals.",
    };
  }
  if (
    args.addCount === 0 &&
    args.removeCount >= 8 &&
    !requestExplicitlyClearsPlan(request)
  ) {
    return {
      refuse: true,
      message:
        "That change would delete the week's meals without adding anything back. Name a specific meal to swap, or say you want the plan cleared.",
    };
  }
  return { refuse: false, message: null };
}
