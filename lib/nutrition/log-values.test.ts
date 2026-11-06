import assert from "node:assert/strict";
import { it } from "node:test";
import { parseNutrition, validateNutritionEstimate } from "./log-values.ts";
it("distinguishes unknown nutrition from an explicit zero", () => {
  assert.deepEqual(parseNutrition({ kcal: "", protein: "0", carbs: "12.5", fat: "" }), { kcal: null, protein: 0, carbs: 12.5, fat: null });
});
it("rejects missing or invalid estimates rather than silently logging zero", () => {
  for (const value of [null, {}, { kcal: 1 }, { kcal: 10, protein: -1, carbs: 1, fat: 1 }]) {
    assert.throws(() => validateNutritionEstimate(value));
  }
  assert.throws(() => parseNutrition({ kcal: "-1", protein: "", carbs: "", fat: "" }));
});
