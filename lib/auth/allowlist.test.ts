import assert from "node:assert/strict";
import test from "node:test";
import { isEmailAllowed } from "./allowlist.ts";
test("allowlist applies consistently to alternate login paths", () => {
 assert.equal(isEmailAllowed("Alice@example.com", " alice@example.com, bob@example.com "), true);
 assert.equal(isEmailAllowed("outside@example.com", "alice@example.com"), false);
 assert.equal(isEmailAllowed(undefined, "alice@example.com"), false);
 assert.equal(isEmailAllowed("outside@example.com", ""), true);
});
