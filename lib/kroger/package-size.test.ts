import test from "node:test";
import assert from "node:assert/strict";
import { confirmedItems, reviewCart, packageCount, subtotal } from "./package-size";
const milk = { key: "a", name: "Milk", qty: 4.5, unit: "cup", checked: false };
const product = {
  upc: "12345678901",
  productId: "products1",
  sizeText: "32 fl oz",
  description: "Plain milk",
  priceCents: 320,
  salePriceCents: 299,
  aisleNumber: "6",
};
test("cart pack suggestions require compatible measurements", () => {
  assert.equal(packageCount(milk, "32 fl oz"), 2);
  assert.equal(packageCount(milk, "12 oz"), null);
  assert.equal(packageCount(milk, "12 ct / 2 fl oz"), null);
  assert.equal(packageCount({ ...milk, unit: "each", qty: 13 }, "1 dozen"), 2);
  assert.equal(packageCount({ ...milk, unit: "each", qty: 13 }, "6 ct"), 3);
  assert.equal(packageCount({ ...milk, unit: "can", qty: 2 }, "14 oz"), null);
  assert.equal(packageCount({ ...milk, unit: "lb", qty: 1.5 }, "8 oz"), 3);
  assert.equal(packageCount({ ...milk, review: "Check" }, "1 qt"), null);
  assert.equal(packageCount({ ...milk, unit: "g", qty: 90000 }, "1 g"), null);
});
test("only the reviewed items, pack counts and current products enter the cart", () => {
  const matches = reviewCart(
    [milk, { ...milk, key: "b", checked: true }, { ...milk, key: "c", name: "Unmatched" }],
    { milk: product },
  );
  const a = matches[0].choice!,
    b = matches[1].choice!;
  assert.equal(matches[2].choice, null);
  assert.equal(reviewCart([milk], { milk: { ...product, upc: null } })[0].choice, null);
  assert.deepEqual(subtotal([a]), { packages: 2, cents: 598, missing: 0 });
  assert.deepEqual(confirmedItems(matches, [{ ...a, quantity: 1 }, b]), [{ upc: product.upc, quantity: 3 }]);
  assert.equal(confirmedItems(matches, [a, a]), null);
  for (const change of [
    { checked: true },
    { price: null },
    { upc: "12345678902" },
    { quantity: -1 },
    { quantity: 100 },
    { size: "1 qt" },
    { key: "z" },
  ]) {
    assert.equal(confirmedItems(matches, [{ ...a, ...change }]), null);
  }
});
