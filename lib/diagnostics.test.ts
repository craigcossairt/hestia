import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSamples, summarize } from "./diagnostics";
test("device measurements accept only known numeric pairs, cap history and show medians", () => {
  const input = [
    ["CLS", 0],
    ["__proto__", 1],
    ["FCP", -1],
    ["LCP", 5, "name"],
    ["/recipes/abc", 100],
    ["change-step", 12],
    ["change-step", 30],
    ["save-error", 1],
  ];
  const safe = parseSamples(JSON.stringify(input));
  assert.equal(safe.length, 4);
  assert.deepEqual(
    summarize(safe).map((r) => r.typical),
    ["21.0 ms", "—", "0.000"],
  );
  assert.equal(parseSamples(JSON.stringify(Array.from({ length: 170 }, (_, i) => ["LCP", i])))[0][1], 20);
  assert.deepEqual(parseSamples("{bad"), []);
});
