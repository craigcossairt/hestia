import assert from "node:assert/strict";
import test from "node:test";
import { checkoffTime } from "./checkoff-time.ts";

const now = Date.parse("2026-12-31T12:00:00Z");
const minute = 60_000;
const ago = (ms: number) => new Date(now - ms).toISOString();

test("a checkoff keeps the time it was made, however slow the request", () => {
  assert.equal(checkoffTime(now - 30 * minute, now, now), ago(30 * minute));
  assert.equal(checkoffTime(now - 30 * minute, now - 20_000, now), ago(30 * minute));
});
test("a phone with a wrong clock is corrected", () => {
  for (const wrong of [-2 * 24 * 60 * minute, 3 * 60 * minute])
    assert.equal(checkoffTime(now + wrong - 5 * minute, now + wrong, now), ago(5 * minute));
});
test("a time is never in the future, and older saves count as made now", () => {
  assert.equal(checkoffTime(now + 5000, now + 5000, now), ago(0));
  assert.equal(checkoffTime(undefined, undefined, now), ago(0));
  assert.equal(checkoffTime(undefined, now, now), ago(0));
});
