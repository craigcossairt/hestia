import { test } from "node:test";
import assert from "node:assert/strict";
import { dinnerIdeas, itemNames, dueSoon } from "./suggest";
import { freePortions, thawReminders } from "./leftovers";
import { intake } from "@/lib/nutrition/coverage";
const spinach = { qty: 1, unit: "cup", name: "spinach", expires_at: "2026-12-16T06:59:59Z" };
const row = {
  id: "1",
  name: "Greens",
  ingredients_json: [spinach],
  steps_json: [{ text: "Simmer" }],
  rating: 5,
  cooks: 2,
  again: true,
  saved: true,
  time_min: 18,
};
const diners = { allergies: ["milk"], dietary_restrictions: [], dislikes: [] };
test("dinner ideas explain use-soon and history without changing the household pantry", () => {
  const stock = [spinach];
  const list = dinnerIdeas(
    [
      row,
      { ...row, id: "2", name: "Creamed spinach", steps_json: [{ text: "Add cream." }] },
      { ...row, id: "3", name: "Another dish", again: false },
      { ...row, id: "4", name: "Quick soup", ingredients_json: [{ ...spinach, name: "kale" }] },
    ],
    stock,
    {},
    diners,
    "2026-12-15",
    "America/Denver",
    itemNames("Spinach, onions, spinach"),
  );
  assert.deepEqual(list, [
    {
      id: "1",
      name: "Greens",
      reasons: ["Uses spinach", "spinach due soon", "18 min", "Made twice", "Enough measured stock"],
    },
  ]);
  assert.equal(stock[0].qty, 1);
  assert.equal(dueSoon(stock, "2026-12-16", "America/Denver").length, 0);
  assert.equal(dinnerIdeas([row], [], {}, diners, "2026-12-12", "UTC", ["onion"]).length, 0);
});
test("nutrition totals measure known intake and retain real zeroes", () => {
  const blank = { kcal: null, protein: null, carbs: null, fat: null };
  const result = intake([blank, { ...blank, kcal: 560, protein: 0 }]);
  assert.deepEqual(result.kcal, { known: 1, total: 560, complete: false });
  assert.equal(result.protein.total, 0);
  assert.equal(result.fat.total, null);
  assert.equal(intake([]).kcal.total, null);
  assert.ok(intake([{ ...blank, kcal: 560 }]).kcal.complete);
});
test("thaw reminders do not release frozen or scheduled food", () => {
  const batch = {
    id: "a",
    name: "Soup",
    recipe_id: "r",
    plan_entry_id: "p",
    remaining_portions: 4,
    reserved: 1,
    frozen_portions: 2,
    thaw_on: "2026-12-17",
    cooked_at: "2026-12-15",
  };
  assert.equal(freePortions(batch), 1);
  assert.equal(thawReminders([batch], "2026-12-16").length, 0);
  assert.equal(thawReminders([batch], "2026-12-17").length, 1);
  assert.equal(freePortions(batch), 1);
});
