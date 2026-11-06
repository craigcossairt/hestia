import assert from "node:assert/strict";
import { test } from "node:test";
import { toggleCookTimer, secondsLeft, settleCookTimers, parseCookTimers } from "./cook-timers.ts";

test("starting another step preserves an earlier running timer", () => {
  const first = toggleCookTimer([], 0, 60, 1000);
  const both = toggleCookTimer(first, 2, 120, 11000);
  assert.equal(secondsLeft(both[0], 11000), 50);
  const settled = settleCookTimers(both, 61000);
  assert.equal(settled[0].completed, true);
  assert.equal(settled[1].endsAt, 131000);
});
test("pause survives serialization and resume uses remaining time", () => {
  const started = toggleCookTimer([], 1, 60, 0);
  const paused = toggleCookTimer(started, 1, 60, 20000);
  const restored = parseCookTimers(JSON.stringify(paused));
  assert.equal(secondsLeft(restored[0], 90000), 40);
  assert.equal(toggleCookTimer(restored, 1, 60, 90000)[0].endsAt, 130000);
});
test("expired restored timer stays completed instead of restarting", () => {
  const restored = parseCookTimers(JSON.stringify(toggleCookTimer([], 0, 60, 0)));
  const settled = settleCookTimers(restored, 180000);
  assert.equal(settled[0].remainingSec, 0);
  assert.equal(settled[0].completed, true);
  assert.equal(settleCookTimers(settled, 200000), settled);
});
test("invalid persisted timers are discarded", () => {
  assert.deepEqual(parseCookTimers('{"bad":true}'), []);
  assert.deepEqual(parseCookTimers('[{"stepIndex":-1}]'), []);
});
