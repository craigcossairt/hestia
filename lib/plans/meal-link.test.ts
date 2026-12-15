import test from "node:test";
import assert from "node:assert/strict";
import { cookingContext, recipeHref } from "./meal-link";
import { addDays, mondayOfWeek, dateInTimeZone } from "../dates";

const slot = {
  id: "tue",
  recipe_id: "chili",
  date: "2026-12-15",
  slot: "lunch",
  status: "planned",
  is_leftover_of: null,
  batch_servings: 6,
  servings_used: 1,
  cook_label: null,
  remaining: null,
} as const;

test("plan, daily card and direct cook links retain the same planned lunch", () => {
  const url = (cook: boolean) => new URL(recipeHref(slot.recipe_id, slot.id, cook), "https://local.test");
  assert.equal(url(false).pathname, "/recipes/chili");
  assert.equal(url(true).pathname, "/recipes/chili/cook");
  for (const cook of [false, true]) {
    const context = cookingContext(slot.recipe_id, url(cook).searchParams.get("plan")!, [slot]);
    assert.deepEqual(context, { state: "planned", target: slot });
  }
  assert.equal(recipeHref("chili"), "/recipes/chili");
});
test("changed, eaten, skipped and leftover meals cannot create a fresh batch by accident", () => {
  const resolve = (patch: object) => cookingContext("chili", "tue", [{ ...slot, ...patch }]).state;
  assert.equal(resolve({ recipe_id: "changed" }), "unavailable");
  assert.equal(resolve({ status: "logged" }), "recorded");
  assert.equal(resolve({ status: "skipped" }), "skipped");
  assert.equal(resolve({ remaining: 0 }), "recorded");
  assert.equal(resolve({ is_leftover_of: "other" }), "leftover");
  const other = { ...slot, id: "wed", date: "2026-12-16" };
  assert.deepEqual(cookingContext("chili", undefined, [slot, other]), {
    state: "choose",
    choices: [slot, other],
  });
});
test("week navigation keeps dates independent of browser time zone", () => {
  assert.equal(mondayOfWeek(addDays("2026-12-14", 7)), "2026-12-21");
  assert.equal(
    mondayOfWeek(dateInTimeZone(new Date("2026-12-14T01:00:00Z"), "America/Denver")),
    "2026-12-07",
  );
  assert.equal(addDays("2026-12-28", 7), "2027-01-04");
});
