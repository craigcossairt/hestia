import { test } from "node:test";
import assert from "node:assert/strict";
import { toggleChoice, chooseMeals, selectedSlots } from "./selection";
import { availableDinners } from "./dinners";

test("dinner-only ignores program extras and offers the next open household day first", () => {
  assert.deepEqual(selectedSlots({ dinners_only: true, include_beverage: true, include_snack: true }), [
    "dinner",
  ]);
  assert.deepEqual(selectedSlots({ include_dessert: true }), ["breakfast", "lunch", "dinner", "dessert"]);
  assert.deepEqual(availableDinners("2026-12-14", "2026-12-16", ["2026-12-16", "2026-12-18"]), [
    "2026-12-17",
    "2026-12-19",
    "2026-12-20",
    "2026-12-14",
    "2026-12-15",
  ]);
});
test("a preview never attaches leftovers to an unselected dish or the wrong index", () => {
  const ideas = [
    { date: "2026-12-15", slot: "lunch", recipe: { name: "rice" } },
    { date: "2026-12-15", slot: "dinner", recipe: { name: "soup" } },
    { date: "2026-12-16", slot: "lunch", is_leftover_of_index: 1 },
  ];
  const all = new Set([0, 1, 2]);
  const subset = toggleChoice(ideas, all, 0);
  assert.deepEqual(chooseMeals(ideas, subset), [ideas[1], { ...ideas[2], is_leftover_of_index: 0 }]);
  assert.deepEqual(toggleChoice(ideas, subset, 1), new Set());
  assert.deepEqual(toggleChoice(ideas, new Set(), 2), new Set([1, 2]));
  assert.equal(chooseMeals(ideas, new Set([2])).length, 0);
  assert.equal(
    chooseMeals([...ideas, { date: "2026-12-13", slot: "dinner", is_leftover_of_index: 0 }], new Set([0, 3]))
      .length,
    1,
  );
});
