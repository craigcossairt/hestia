import assert from "node:assert/strict";
import test from "node:test";
import { availability } from "./availability";
import { deriveGroceryList } from "./derive";
import type { Ingredient } from "@/lib/types/database";

const milk = { name: "milk", unit: "cup", qty: 2 };
const beans = { name: "beans", unit: "can", qty: 1 };
const jar = { ...beans, unit: "jar" };
const plan = (
  items: Ingredient[],
  trip = "this",
  overrides = new Map(),
  id = "dinner",
  pantry: Ingredient[] = [],
) =>
  deriveGroceryList({
    plan: [{ id, ingredients: items, recipeName: "Dinner" }],
    pantry,
    trip,
    overrides,
  });
test("compatible units, repeated ingredients, incompatible packages and sizes", () => {
  assert.equal(availability([milk], [{ ...milk, unit: "tbsp", qty: 8 }])[0].label, "Short by 1½ cups");
  assert.equal(availability([milk, milk], [milk])[1].state, "short");
  assert.equal(availability([beans], [jar])[0].state, "check");
  assert.equal(availability([beans], [beans])[0].label, "Check package size");
  assert.equal(
    availability([{ ...beans, package_size: "14oz" }], [{ ...beans, package_size: "28 oz" }])[0].state,
    "check",
  );
  assert.equal(availability([milk], [{ ...milk, unit: "g" }])[0].state, "check");
  assert.equal(plan([beans, jar]).total, 2);
  assert.equal(plan([beans], "t", new Map(), "dinner", [jar]).total, 1);
  const list = plan([milk], "t", new Map(), "dinner", [{ ...milk, qty: 0.5 }]);
  assert.equal(list.sections[0].items[0].qty, 1.5);
  assert.ok(list.sections[0].items[0].breakdown[1].includes("½ cup"));
});
test("a changed trip, amount or source cannot inherit a check, even from an offline replay", () => {
  const key = plan([milk]).sections[0].items[0].key;
  const checks = new Map([[key, { checked: true }]]);
  assert.equal(plan([milk], "this", checks).checked.size, 1);
  assert.equal(plan([milk], "next", checks).checked.size, 0);
  assert.equal(plan([milk], "this", checks, "other").checked.size, 0);
  const doubled = plan([milk, milk], "this", checks);
  assert.equal(doubled.checked.size, 0);
  assert.equal(doubled.sections[0].items[0].changed, true);
});
test("uncertain ingredients, optional items and staples stay out of automatic purchases", () => {
  const list = plan([
    { ...beans, optional: true },
    { ...milk, amount_kind: "range", qty_max: 4 },
  ]);
  assert.equal(list.total, 0);
  assert.equal(list.excluded.length, 2);
  assert.equal(availability([beans], [], { staples: ["beans"] })[0].state, "staple");
  assert.equal(
    availability([{ name: "coconut water", qty: 2, unit: "cup" }], [], { neverShop: ["water"] })[0].state,
    "short",
  );
});
