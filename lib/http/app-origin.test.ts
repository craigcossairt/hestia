import assert from "node:assert/strict";
import test from "node:test";
import { appOrigin } from "./app-origin";

test("local restores and offline sync keep the browser's actual loopback host and port", () => {
  const nextUrl = new URL("http://localhost:58256/api/recipes/archive");
  for (const host of ["localhost:58256", "127.0.0.1:58256", "[::1]:58256"]) {
    const headers = new Headers({ host });
    assert.equal(appOrigin({ nextUrl, headers }), "http://" + host);
  }
});
