import type { CookingCompletion } from "@/app/actions/complete-cooking";
import type { CookingSlot } from "@/lib/plans/meal-link";
import type { Recipe } from "@/lib/types/database";
import { identify, type Action } from "./flow";
import type { CookTimer } from "./cook-timers";

export type View = "recipe" | "cook" | "flow" | "print";
export type NamedTimer = CookTimer & { stepId: string; name: string };
export type CookHistory = {
  id: string;
  request_id?: string;
  plan_entry_id: string | null;
  recipe_revision: string | null;
  cooked_at: string;
  cook_note: string | null;
  cook_label: string | null;
  make_again: boolean | null;
  remaining_portions: number;
  portions_cooked: number;
  frozen_portions: number;
  thaw_on: string | null;
};
export type Session = {
  version: 1;
  ownerId: string;
  recipe: Recipe;
  slot: CookingSlot | null;
  active: string;
  checked: string[];
  checkedUses?: string[];
  done: string[];
  batch: number;
  timers: NamedTimer[];
  updatedAt: number;
  keep: boolean;
  pinned: boolean;
  requestId: string;
  pending?: CookingCompletion;
  view: View;
  savedAt?: number;
  awaitingReview?: number;
  recorded?: boolean;
  serveAt?: string;
};
export function sessionKey(owner: string, id: string, plan?: string | null) {
  return `hestia:kitchen:1:${owner}:${id}:${plan ?? "unplanned"}`;
}

// Persist only the cooking instructions. Household details, private notes,
// nutrition and source archives stay out of the offline cookbook.
export function snapshot(recipe: Recipe): Recipe {
  return {
    id: recipe.id,
    name: recipe.name,
    revision: recipe.revision,
    servings: recipe.servings,
    ingredients_json: identify(recipe.ingredients_json, "i"),
    steps_json: identify(recipe.steps_json, "s"),
    time_min: recipe.time_min,
    flow_json: recipe.flow_json,
    origin: recipe.origin,
    yield_confirmed: recipe.yield_confirmed,
    owner_id: null,
    source_url: null,
    source_image_url: null,
    photo_url: null,
    source_text: null,
    recipe_notes: null,
    created_at: recipe.created_at,
    nutrition_source: null,
    prep_min: null,
    cook_min: null,
    kcal: null,
    protein: null,
    carbs: null,
    fat: null,
    tags: [],
  };
}
export function begin(ownerId: string, recipe: Recipe, slot: CookingSlot | null, view: View): Session {
  const source = snapshot(recipe);
  return {
    version: 1,
    ownerId,
    recipe: source,
    slot: slot ? { ...slot, cook_label: null } : null,
    active: source.steps_json[0]?.id ?? "",
    checked: [],
    checkedUses: [],
    done: [],
    batch: slot?.batch_servings ?? source.servings,
    timers: [],
    updatedAt: 0,
    keep: false,
    pinned: false,
    requestId: "",
    view,
  };
}
export function parseSession(raw: string | null, ownerId: string, key: string): Session | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as Session;
    if (
      s.version !== 1 ||
      s.ownerId !== ownerId ||
      sessionKey(ownerId, s.recipe.id, s.slot?.id) !== key ||
      typeof s.recipe.name !== "string" ||
      typeof s.recipe.id !== "string" ||
      !Number.isFinite(s.recipe.servings) ||
      s.recipe.servings <= 0 ||
      !Array.isArray(s.recipe.ingredients_json) ||
      !Array.isArray(s.recipe.steps_json) ||
      !Array.isArray(s.checked) ||
      (s.checkedUses !== undefined && !Array.isArray(s.checkedUses)) ||
      !Array.isArray(s.done) ||
      !Array.isArray(s.timers) ||
      !(s.batch > 0 && s.batch <= 100) ||
      typeof s.requestId !== "string" ||
      (s.pending &&
        (s.pending.requestId !== s.requestId ||
          s.pending.recipeId !== s.recipe.id ||
          (s.pending.planEntryId ?? null) !== (s.slot?.id ?? null)))
    )
      return null;
    return s;
  } catch {
    return null;
  }
}
export function keyFor(s: Session) {
  return sessionKey(s.ownerId, s.recipe.id, s.slot?.id);
}
export function resumeLink(s: Session) {
  const plan = s.slot ? "plan=" + encodeURIComponent(s.slot.id) : "unplanned=1";
  return "/recipes/" + encodeURIComponent(s.recipe.id) + "/cook?" + plan + "&view=cook";
}
export function changedSlot(saved: CookingSlot | null, current: CookingSlot | null) {
  return (
    saved?.id !== current?.id ||
    saved?.date !== current?.date ||
    saved?.slot !== current?.slot ||
    saved?.batch_servings !== current?.batch_servings ||
    saved?.recipe_id !== current?.recipe_id
  );
}
export function toggle(values: string[], item: string) {
  return values.includes(item) ? values.filter((v) => v !== item) : [...values, item];
}
// Checking a shared ingredient in the prep list only means it is ready.
// "Added to marinade" must never mark "added to glaze" as done.
export function dividedIngredient(actions: Action[], step: Action, id: string) {
  return actions.some((a) => a.id !== step.id && a.uses.some((use) => use.ingredientId === id));
}
const portionKey = (step: Action, id: string) => JSON.stringify([step.id, id]);
export function stepChecks(session: Session, actions: Action[], step: Action) {
  return step.uses
    .map((use) => use.ingredientId)
    .filter((id) =>
      dividedIngredient(actions, step, id)
        ? session.checkedUses?.includes(portionKey(step, id))
        : session.checked.includes(id),
    );
}
export function toggleStepCheck(
  session: Session,
  actions: Action[],
  step: Action,
  id: string,
): Partial<Session> {
  if (!dividedIngredient(actions, step, id)) return { checked: toggle(session.checked, id) };
  const key = portionKey(step, id);
  const checkedUses = toggle(session.checkedUses ?? [], key);
  const checked =
    checkedUses.includes(key) && !session.checked.includes(id) ? [...session.checked, id] : session.checked;
  return { checked, checkedUses };
}
export function clockLabel(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    (hours ? hours + ":" : "") + pad(Math.floor((seconds % 3600) / 60)) + ":" + pad(Math.floor(seconds % 60))
  );
}
