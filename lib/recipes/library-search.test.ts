import assert from "node:assert/strict";
import test from "node:test";
import { parseLibrarySearch } from "./library-search.ts";

test("library search validates URL filters and preserves an older page", () => {
  const parsed = parseLibrarySearch({ page: "4", q: "  soup  ", filter: "vegetarian,unknown,vegetarian", meal: "dinner", tab: "rated" });
  assert.equal(parsed.page, 4);
  assert.equal(parsed.q, "soup");
  assert.deepEqual(parsed.filters, ["vegetarian"]);
  assert.equal(parsed.sort, "rating");
});
test("malformed pagination cannot produce a negative or unbounded offset", () => {
  assert.equal(parseLibrarySearch({ page: "Infinity" }).page, 1);
  assert.equal(parseLibrarySearch({ page: "-5" }).page, 1);
  assert.equal(parseLibrarySearch({ page: ["3", "9"] }).page, 3);
  assert.equal(parseLibrarySearch({ page: "1000000" }).page, 100000);
});
