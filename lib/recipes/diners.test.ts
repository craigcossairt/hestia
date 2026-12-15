import { test } from "node:test";
import assert from "node:assert/strict";
import { conflicts, suggestionConflicts, filterSwaps, selectDiners, planningConflict } from "./diners";
const p = {
  allergies: ["Peanuts"],
  dietary_restrictions: ["No pork"],
  family_json: [
    {
      id: "child",
      name: "D",
      age: 5,
      dietary_restrictions: ["dairy-free"],
      allergies: ["Sesame", "tree nuts"],
      disliked_foods: ["peas"],
    },
  ],
};
const all = selectDiners(p);
test("the default includes every diner, keeps dislikes soft and rejects changed diner lists", () => {
  assert.deepEqual(
    conflicts("peanut oil and tahini with parmesan and cashews, pork", all).sort(),
    ["Peanuts", "No pork", "Sesame", "tree nuts", "dairy-free"].sort(),
  );
  assert.deepEqual(conflicts("eggplant, strawberries, peas", all), []);
  assert.deepEqual(conflicts("tahini", selectDiners(p, ["self"])), []);
  assert.throws(() => selectDiners(p, ["removed"]));
  assert.throws(() => selectDiners(p, []));
  assert.equal(conflicts("eggplant", selectDiners({ allergies: ["egg"] })).length, 0);
});
test("filter suggestions including instructions, with no minimum number of results", () => {
  const swap = { name: "chives", qty_text: "1 tsp", reason: "use tahini as a base" };
  assert.deepEqual(filterSwaps([swap], all), []);
  assert.match(
    planningConflict([{ recipe: { name: "Soup", ingredients: [{ name: "groundnuts" }], steps: [] } }], p)!,
    /Peanuts/,
  );
  assert.equal(
    planningConflict([{ recipe: { name: "Soup", ingredients: [{ name: "peas" }], steps: [] } }], p),
    null,
  );
});

test("check family plates, prep notes and the original ingredient wording", () => {
  assert.deepEqual(suggestionConflicts({ plates: [{ portion_text: "top with tahini" }] }, all), ["Sesame"]);
  assert.deepEqual(suggestionConflicts({ lanes: [{ blocks: [{ note: "garnish with groundnuts" }] }] }, all), [
    "Peanuts",
  ]);
  assert.deepEqual(suggestionConflicts({ peanuts: 0, prep_tip: "serve with peas" }, all), []);
  assert.match(
    planningConflict(
      [{ recipe: { name: "Noodles", ingredients: [{ name: "sauce", raw: "sesame dressing" }], steps: [] } }],
      p,
    )!,
    /Sesame/,
  );
});

test("free-from labels apply to one mention and never clear an ingredient or warning", () => {
  const diet = { dietary_restrictions: ["gluten-free", "dairy-free"] };
  const diners = selectDiners(diet);
  const bowl = {
    name: "Gluten-free rice bowl",
    ingredients: [{ name: "rice" }, { name: "carrots" }],
    steps: [{ text: "Use a dairy‑free dressing." }],
    tips: ["Keep it gluten free."],
  };
  assert.equal(planningConflict([{ recipe: bowl }], diet), null);
  assert.deepEqual(conflicts("Gluten-free rice with wheat flour", diners), ["gluten-free"]);
  assert.deepEqual(conflicts("Dairy free, but may contain dairy", diners), ["dairy-free"]);
  assert.deepEqual(conflicts("Not gluten-free", diners), ["gluten-free"]);
  assert.deepEqual(conflicts("Milk, free-range eggs", diners), ["dairy-free"]);
  assert.match(
    planningConflict([{ recipe: { ...bowl, ingredients: [{ name: "barley" }] } }], diet)!,
    /gluten-free/,
  );
  assert.match(planningConflict([{ recipe: { ...bowl, tips: ["Add butter"] } }], diet)!, /dairy-free/);
  assert.deepEqual(suggestionConflicts({ name: "milk", tip: "free shipping" }, diners), ["dairy-free"]);
});
