import { test } from "node:test";
import assert from "node:assert/strict";
import { SEED_RECIPES } from "../seed/recipes";
import { resolveFlow, suggestFlow } from "./flow";
import { flowTable } from "./flow-table";
import { amount, portionsLabel, scaleIngredients, scalingWarnings } from "./amount";

const stir = SEED_RECIPES.find((r) => r.name.includes("stir-fry"))!;
const soy = "item-7";

test("portion summaries keep fractions legible before logging a leftover", () => {
  assert.equal(portionsLabel(0), "0 portions");
  assert.equal(portionsLabel(0.5), "½ portion");
  assert.equal(portionsLabel(1), "1 portion");
  assert.equal(portionsLabel(1.5), "1½ portions");
});

test("all starters have explicit yield and a complete one- and two-batch chart", () => {
  assert.equal(SEED_RECIPES.length, 12);
  for (const r of SEED_RECIPES) {
    assert.equal(r.origin, "seed");
    assert.equal(r.servings, r.name === "Turkey chili" ? 4 : 1);
    for (const factor of [1, 2]) {
      const plan = resolveFlow(r.flow_json, r.ingredients_json, r.steps_json, factor);
      assert.deepEqual(plan.issues, [], r.name);
      assert.ok(plan.ready);
      const table = flowTable(plan.actions);
      const cells = table.rows.flat();
      assert.equal(cells.filter((c) => c.kind === "method").length, r.steps_json.length);
      assert.equal(
        cells.reduce((n, c) => n + c.rows * c.columns, 0),
        table.width * table.rows.length,
      );
      for (const item of r.ingredients_json) {
        const actual = plan.actions
          .flatMap((a) => a.allocations)
          .filter((u) => u.ingredient.id === item.id)
          .reduce((n, u) => n + u.qty, 0);
        assert.ok(Math.abs(actual - item.qty * factor) < 0.0001, r.name + " " + item.name);
      }
    }
  }
});
test("the soy split can change without changing demand, temperature or timer", () => {
  const flow = structuredClone(stir.flow_json);
  const use = flow.nodes[1].uses.find((u) => u.ingredientId === soy)!;
  const apply = () => resolveFlow(flow, stir.ingredients_json, stir.steps_json, 2);
  assert.equal(apply().actions[1].allocations[1].label, "2 tbsp");
  use.value = 1.5;
  const { actions, ready } = apply();
  assert.ok(ready);
  assert.match(actions[1].text, /3 tbsp soy sauce/);
  assert.equal(actions[5].allocations[0].label, "1 tbsp");
  assert.equal(actions[0].step.timer_sec, 1500);
  assert.equal(actions[1].allocations[1].remaining, 1);
  assert.equal(scaleIngredients(stir.ingredients_json, 2, 1)[6].qty, 4);
  assert.equal(
    flowTable(actions)
      .rows.flat()
      .filter((c) => c.kind === "ingredient" && "previous" in c.label && c.label.previous.id === "step-4")
      .length,
    1,
  );
  assert.equal(stir.ingredients_json[6].qty, 2);
  const salmon = SEED_RECIPES.find((r) => r.name.includes("salmon"))!;
  assert.match(
    resolveFlow(salmon.flow_json, salmon.ingredients_json, salmon.steps_json, 2).actions[0].text,
    /425 °F/,
  );
  assert.equal(amount({ name: "salt", amount_kind: "to taste", qty: 0, unit: "" }), "to taste");
  assert.equal(scalingWarnings([{ name: "eggs", unit: "each", qty: 0.5 }], 0.5).length, 2);
});
test("loops, dangling references, disconnected dishes and wrong quantities fall back to prose", () => {
  for (const problem of ["cycle", "missing", "dropped", "excess", "short", "unknown", "changed literal"]) {
    const f = structuredClone(stir.flow_json);
    if (problem === "cycle") f.nodes[0].after = ["step-7"];
    if (problem === "missing") f.nodes[1].inputs = ["nope"];
    if (problem === "dropped") f.nodes[6].inputs = ["step-6"];
    if (problem === "excess") f.nodes[1].uses[1].value = 3;
    if (problem === "short") f.nodes[5].uses.shift();
    if (problem === "unknown") f.nodes[0].uses[0].ingredientId = "unknown";
    if (problem === "changed literal") f.nodes[1].uses[1].literal = "3 tbsp";
    const r = resolveFlow(f, stir.ingredients_json, stir.steps_json, 2);
    assert.ok(!r.ready && r.issues.length, problem);
    assert.equal(r.actions[1].text, stir.steps_json[1].text);
    assert.equal(r.actions[1].allocations.length, 0);
  }
  const draft = suggestFlow(stir.ingredients_json, stir.steps_json);
  assert.equal(draft.reviewed, false);
  assert.equal(
    draft.nodes.some((n) => n.uses.some((u) => u.ingredientId === soy)),
    false,
  );
});

test("ambiguous imports make no numeric suggestions for a split, substitute or discarded result", () => {
  for (const [name, first, second] of [
    ["butter", "Melt half the butter.", "Spread butter on the bread."],
    ["water", "Reserve the pasta water.", "Toss with pasta."],
    ["marinade", "Discard the marinade.", "Grill."],
    ["flour", "Use either flour or rice starch.", "Whisk until smooth."],
    ["flour", "Add the flour.", "Add remaining dry ingredients."],
  ]) {
    const lines = [{ name, id: "a", unit: "cup", qty: 2 }];
    const steps = [
      { text: first, id: "one" },
      { text: second, id: "two" },
    ];
    const draft = suggestFlow(lines, steps);
    assert.deepEqual(
      draft.nodes.flatMap((n) => n.uses),
      [],
      name,
    );
    assert.ok(!resolveFlow({ ...draft, reviewed: true }, lines, steps, 2).ready);
  }
});
test("a mistaken link to a unique temperature, duration or pan size stays unscaled", () => {
  for (const token of [
    "425 °F",
    "425F",
    "425 degrees",
    "425 minutes",
    "425-inch",
    "425 cm",
    "425 × 10",
    "425 ml",
  ]) {
    const line = { name: "flour", id: "a", unit: "cup", qty: 2 };
    const step = { text: "Use " + token + " for flour.", id: "one" };
    const suggestion = suggestFlow([line], [step]);
    suggestion.nodes[0].uses[0].literal = "425";
    const resolved = resolveFlow({ ...suggestion, reviewed: true }, [line], [step], 2);
    assert.ok(!resolved.ready, token);
    assert.equal(resolved.actions[0].text, step.text);
  }
});
