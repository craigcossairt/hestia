import { test } from "node:test";
import assert from "node:assert/strict";
import type { Recipe } from "@/lib/types/database";
import { begin, parseSession, sessionKey, changedSlot, stepChecks, toggleStepCheck } from "./cooking-session";
import { resolveFlow } from "./flow";
import { SEED_RECIPES } from "../seed/recipes";
import type { CookingSlot } from "../plans/meal-link";

test("a cook persists its own revision, no household notes, and rejects a different user or slot", () => {
  const recipe = {
    ...SEED_RECIPES[0],
    id: "a",
    revision: "before",
    recipe_notes: "private",
    source_text: "private",
    family_notes_json: [{ member_name: "private" }],
  } as unknown as Recipe;
  const slot = {
    id: "s",
    recipe_id: "a",
    batch_servings: 3,
    date: "2026-12-15",
    slot: "lunch",
    cook_label: "private",
  } as CookingSlot;
  const session = begin("user", recipe, slot, "flow");
  const key = sessionKey("user", "a", "s");
  const raw = JSON.stringify(session);
  assert.ok(!raw.includes("private"));
  assert.equal(parseSession(raw, "other", key), null);
  assert.equal(parseSession(raw, "user", sessionKey("user", "a", "t")), null);
  assert.equal(parseSession(raw, "user", key)?.batch, 3);
  assert.equal(parseSession(raw, "user", key)?.recipe.revision, "before");
  assert.equal(changedSlot(session.slot, slot), false);
  assert.equal(changedSlot(session.slot, { ...slot, date: "2026-12-16" }), true);
  assert.equal(changedSlot(session.slot, { ...slot, batch_servings: 4 }), true);
  assert.equal(parseSession("expired", "user", key), null);
});

test("preparing soy sauce and using it twice are separate checks even on resume", () => {
  const recipe = {
    ...SEED_RECIPES.find((r) => r.name.includes("stir-fry")),
    id: "a",
    revision: "v1",
  } as unknown as Recipe;
  const s = begin("u", recipe, null, "cook");
  const { actions } = resolveFlow(recipe.flow_json, s.recipe.ingredients_json, s.recipe.steps_json, 2);
  const soy = "item-7";
  const step2 = actions[1],
    step6 = actions[5];
  Object.assign(s, toggleStepCheck(s, actions, step2, soy));
  assert.ok(s.checked.includes(soy));
  assert.ok(stepChecks(s, actions, step2).includes(soy));
  const resumed = parseSession(JSON.stringify(s), "u", sessionKey("u", "a"))!;
  assert.ok(!stepChecks(resumed, actions, step6).includes(soy));
  Object.assign(resumed, toggleStepCheck(resumed, actions, step6, soy));
  Object.assign(resumed, toggleStepCheck(resumed, actions, step2, soy));
  assert.ok(!stepChecks(resumed, actions, step2).includes(soy));
  assert.ok(stepChecks(resumed, actions, step6).includes(soy));
  assert.ok(!stepChecks({ ...s, checkedUses: undefined }, actions, step2).includes(soy));
});
