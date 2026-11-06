import assert from "node:assert/strict";
import test from "node:test";
import { canOptimizeFoodImage } from "./image-source.ts";
test("image optimization only fetches known public recipe image origins", () => {
  const storage = "https://house.supabase.co";
  assert.equal(canOptimizeFoodImage(`${storage}/storage/v1/object/public/recipe-photos/a.png`, storage), true);
  assert.equal(canOptimizeFoodImage(`${storage}/storage/v1/object/private/private/a.png`, storage), false);
  assert.equal(canOptimizeFoodImage("https://images.pexels.com/photos/123/a.jpg", storage), true);
  assert.equal(canOptimizeFoodImage("https://images.pexels.com.evil.test/photos/a.jpg", storage), false);
  assert.equal(canOptimizeFoodImage("http://127.0.0.1/a.jpg", storage), false);
});
