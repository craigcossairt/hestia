import { test } from "node:test";
import assert from "node:assert/strict";
import { shoppingList, shoppingWindow, reconcileChecks } from "./trip";
const profile = { shopping_trip: "a", usual_staples: [], never_shop_items: [] };
const item = { name: "soy sauce", qty: 2, unit: "tbsp" };
const dish = {
  id: "id",
  recipe_id: "recipe",
  name: "Dinner",
  servings: 1,
  batch: 2,
  ingredients: [item],
  meal_date: "2026-12-14",
  flexible: true,
};
const stock = [{ ...item, qty: 1 }];
const soap = { id: "x", name: "soap", unit: "bottle", qty: 1, aisle: "household" as const };
test("selected week and the rolling seven days use household dates", () => {
  assert.deepEqual(shoppingWindow("2026-12-13"), {
    from: "2026-12-13",
    through: "2026-12-19",
    calendar: false,
    week: "2026-12-07",
  });
  assert.equal(shoppingWindow("2026-12-13", "2027-01-01").from, "2026-12-28");
  assert.equal(shoppingWindow("2026-12-13", "2026-02-31").calendar, false);
});
test("moving one dinner preserves the purchase, a changed amount, recipe or new trip needs review", () => {
  const list = shoppingList(profile, [dish], stock, [], [soap]);
  assert.equal(list.total, 2);
  const first = list.sections[0].items[0];
  assert.equal(first.qty, 3);
  assert.equal(first.unit, "tbsp");
  const check = { item_key: first.key, checked: true };
  const scheduled = { ...dish, meal_date: "2026-12-22", flexible: false };
  const next = shoppingList(profile, [scheduled], stock, [check], [soap]);
  assert.ok(next.checked.has(first.key));
  for (const changed of [
    shoppingList(profile, [{ ...scheduled, batch: 3 }], stock, [check], []),
    shoppingList(profile, [{ ...scheduled, recipe_id: "other" }], stock, [check], []),
    shoppingList({ ...profile, shopping_trip: "b" }, [scheduled], stock, [check], []),
    shoppingList(profile, [scheduled], [], [check], []),
  ]) {
    assert.equal(changed.checked.size, 0);
    assert.equal(reconcileChecks(changed, [first]).stale.length, 1);
  }
  assert.equal(reconcileChecks(next, [first]).current.length, 1);
});
