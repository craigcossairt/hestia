import assert from "node:assert/strict";
import { test } from "node:test";
import { nutritionContext } from "./nutrition-context.ts";
import { nutritionModeInstruction } from "./prompts/system.ts";

test("planning-only profiles suppress retained personal targets and weight goals", () => {
  assert.deepEqual(nutritionContext({ nutrition_tracking: false, goal: "lose", kcal_target: 2140, protein_target: 140, carbs_target: 220, fat_target: 70 }), {
    nutrition_tracking: false, goal: null, kcal_target: null, protein_target: null, carbs_target: null, fat_target: null,
  });
});
test("missing targets are unknown instead of invented defaults", () => {
  assert.equal(nutritionContext(null).kcal_target, null);
  assert.equal(nutritionContext({ nutrition_tracking: true }).protein_target, null);
  assert.match(nutritionModeInstruction(false), /Do not invent calorie or macro targets/);
  assert.match(nutritionModeInstruction(true), /missing target means unknown/);
});
