import { test } from "node:test";
import assert from "node:assert/strict";
import { begin } from "./cooking-session";
import { dependencies } from "./flow";
import { serveTogether, servingClock } from "./serve-time";
import { SEED_RECIPES } from "../seed/recipes";
function example(title: string, id: string) {
  const seed = SEED_RECIPES.find((r) => r.name.includes(title))!;
  return begin(
    "owner",
    { ...structuredClone(seed), id, revision: id, owner_id: "owner", created_at: "" } as never,
    null,
    "flow",
  );
}
test("two stir-fries share a wok, keep dependency order and never overlap hands-on steps", () => {
  const dishes = [example("stir-fry", "main"), example("stir-fry", "side")];
  const { schedule, issues } = serveTogether(dishes, "00:20");
  assert.deepEqual(issues, []);
  assert.equal(schedule.length, 14);
  assert.ok(schedule[0].start < 0);
  assert.equal(Math.max(...schedule.map((s) => s.end)), 1200);
  for (const node of schedule) {
    for (const dep of dependencies(node.action)) {
      assert.ok(
        schedule.find((other) => other.dish === node.dish && other.action.id === dep)!.end <= node.start,
      );
    }
    for (const other of schedule.filter((n) => n !== node)) {
      assert.ok(node.start >= other.handsUntil || node.handsUntil <= other.start);
      if (node.gear.some((g) => other.gear.includes(g)))
        assert.ok(node.start >= other.end || node.end <= other.start);
    }
  }
  const wok = schedule.filter((s) => s.gear.includes("wok")).map((s) => s.dish);
  assert.deepEqual(wok.slice(0, 4), Array(4).fill(wok[0]));
  assert.deepEqual(wok.slice(4), Array(4).fill(wok[4]));
  assert.notEqual(wok[0], wok[4]);
  assert.ok(schedule.some((n, i) => schedule[i + 1]?.start < n.end && n.action.unattended));
  assert.equal(servingClock(-15), "23:59:45 · previous day");
  assert.equal(servingClock(-90000), "23:00 · 2 days earlier");
});
test("skip timing guesses and schedules for unreviewed maps and invalid serving times", () => {
  const oats = example("Overnight", "oats");
  assert.match(serveTogether([oats], "08:00").issues[0], /step 2/);
  assert.equal(serveTogether([oats], "08:00").schedule.length, 0);
  const dish = example("stir-fry", "main");
  dish.recipe.flow_json!.nodes[1].unattended = undefined;
  assert.equal(serveTogether([dish], "18:00").schedule.length, 0);
  dish.recipe.flow_json!.reviewed = false;
  assert.match(serveTogether([dish], "18:00").issues[0], /Review/);
  assert.equal(serveTogether([dish], "24:00").schedule.length, 0);
});
