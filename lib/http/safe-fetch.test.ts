import assert from "node:assert/strict";
import test from "node:test";
import { isPublicAddress, validatePublicUrl } from "./safe-fetch.ts";

test("rejects local, reserved and mapped addresses", () => {
  for (const address of ["127.0.0.1", "10.0.0.1", "169.254.169.254", "172.16.1.1", "192.168.1.1", "100.64.0.1", "::1", "::ffff:127.0.0.1", "fc00::1", "fe80::1", "2002:7f00:1::"]) assert.equal(isPublicAddress(address), false, address);
  for (const address of ["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111"]) assert.equal(isPublicAddress(address), true, address);
});
test("normalizes encoded IPv4 and rejects unsupported URLs before DNS", () => {
  for (const url of ["http://2130706433", "http://0x7f000001", "http://localhost", "http://printer.local", "http://user:pass@example.com", "file:///etc/passwd", "https://example.com:8000"]) assert.throws(() => validatePublicUrl(url), undefined, url);
  assert.equal(validatePublicUrl("https://recipes.example.com/dinner").hostname, "recipes.example.com");
});
