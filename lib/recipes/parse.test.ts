import { test } from "node:test";
import assert from "node:assert/strict";
import { parseIngredientLine, parseIngredientPaste } from "./parse-ingredient-line";
import { stepTimer } from "./parse-step-timer";
import { normalizeGeneratedRecipe } from "./normalize-generated-recipe";
import { amount } from "./amount";

test("mixed, attached, Unicode, package and ranged quantities retain their original lines", () => {
  for (const [raw, qty, unit, name] of [
    ["1 1/2 cups flour", 1.5, "cup", "flour"],
    ["200g flour", 200, "g", "flour"],
    ["1¾ c. oats", 1.75, "cup", "oats"],
    ["½tsp salt", 0.5, "teaspoon", "salt"],
    ["2½ pounds potatoes", 2.5, "pound", "potatoes"],
    ["1/4–1/2 cup milk", 0.25, "cup", "milk"],
    ["2 (14 oz) cans tomatoes", 2, "can", "tomatoes"],
    ["2 eggs", 2, "each", "eggs"],
    ["1 ⅓ cups water", 4 / 3, "cup", "water"],
  ] as const) {
    const parsed = parseIngredientLine(raw);
    assert.deepEqual([parsed?.raw, parsed?.qty, parsed?.unit, parsed?.name], [raw, qty, unit, name]);
  }
  for (const [line, unit, pack] of [
    ["2 (14 oz) cans tomatoes", "can", "14 oz"],
    ["2 × 400g cans tomatoes", "can", "400 g"],
    ["2 1L cartons milk", "carton", "1 l"],
    ["2 8-oz boxes pasta", "box", "8 oz"],
  ]) {
    const parsed = parseIngredientLine(line);
    assert.deepEqual([parsed?.qty, parsed?.unit, parsed?.package_size], [2, unit, pack]);
  }
  assert.equal(amount(parseIngredientLine("1/4–1/2 cup milk")!), "¼–½ cup");
  assert.equal(parseIngredientLine("3 to 4 onions")?.qty_max, 4);
});
test("qualitative or missing amounts don't become a quantity of one", () => {
  const rows = parseIngredientPaste("Dressing:\nsalt to taste\nolive oil, as needed\nthyme");
  assert.deepEqual(
    rows.map((r) => r.amount_kind),
    ["to taste", "as needed", "unknown"],
  );
  assert.ok(rows.every((row) => row.qty === 0 && row.section === "Dressing"));
  const recipe = normalizeGeneratedRecipe({ ingredients: [{ name: "milk", unit: "cup", qty: 0 }] });
  assert.equal(recipe.ingredients[0].qty, 0);
});
test("timers recognize compound durations, decimals and the lower end of a range", () => {
  assert.equal(stepTimer("1 hour 30 minutes").timer_sec, 5400);
  assert.equal(stepTimer("1.5 minutes").timer_sec, 90);
  assert.equal(stepTimer("Rest 1 hour, 15 min and 20 sec").timer_sec, 4520);
  const range = stepTimer("Sear 2–3 minutes per side.");
  assert.equal(range.timer_sec, 120);
  assert.match(range.timer_note!, /Per side/);
  assert.equal(stepTimer("350°F for 20 minutes. Cool for 5 minutes.").timer_sec, 1200);
  assert.equal(stepTimer("Use a 9-inch pan").timer_sec, undefined);
});
