import assert from "node:assert/strict";
import test from "node:test";
import { mapSettledLimit } from "./async.ts";
test("bounded work preserves successes and ordering after a provider failure", async () => {
  let active = 0; let peak = 0;
  const results = await mapSettledLimit([1, 2, 3, 4, 5], 2, async (value) => {
    active++; peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 2));
    active--;
    if (value === 2) throw new Error("provider timeout");
    return value * 10;
  });
  assert.equal(peak, 2);
  assert.equal(results[1].status, "rejected");
  assert.deepEqual(results[4], { status: "fulfilled", value: 50 });
});
