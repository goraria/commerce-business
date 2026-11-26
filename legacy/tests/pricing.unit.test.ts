import { expect, it } from "vitest";
import { calculatePrice, optionPrice, roundRatio } from "@/utils/pricing";
import {
  productEditInput,
  checkoutInput,
  variantInput,
  promotionInput,
  pageInput,
} from "@/schemas/commerce";
it("uses integer half-up arithmetic for money", () => {
  expect(roundRatio(101, 5000)).toBe(51);
  expect(roundRatio(1000000000000, 9999)).toBe(999900000000);
});
it("computes discount then exclusive tax and shipping", () => {
  expect(
    calculatePrice(
      10000,
      500,
      { kind: "percent", amount: 1000, maxDiscountMinor: null },
      [{ basisPoints: 1000, inclusive: false }],
    ),
  ).toMatchObject({ discountMinor: 1000, taxMinor: 900, totalMinor: 10400 });
});
it("extracts inclusive tax without adding it a second time", () => {
  expect(
    calculatePrice(11000, 0, null, [{ basisPoints: 1000, inclusive: true }]),
  ).toMatchObject({ inclusiveTaxMinor: 1000, taxMinor: 0, totalMinor: 11000 });
});
it("caps fixed and percentage discounts", () => {
  expect(
    calculatePrice(
      1000,
      0,
      { kind: "fixed", amount: 2000, maxDiscountMinor: null },
      [],
    ).totalMinor,
  ).toBe(0);
  expect(
    calculatePrice(
      10000,
      0,
      { kind: "percent", amount: 5000, maxDiscountMinor: 1000 },
      [],
    ).discountMinor,
  ).toBe(1000);
});
const groups = [
  {
    code: "size",
    min: 1,
    max: 1,
    choices: [
      { code: "large", priceMinor: 2000 },
      { code: "small", priceMinor: 0 },
    ],
  },
];
it("prices approved menu options from server configuration", () => {
  expect(optionPrice(groups, { size: ["large"] })).toBe(2000);
});
it.each([
  {},
  { size: ["forged"] },
  { size: ["large", "large"] },
  { size: ["small"], extra: ["free"] },
])("rejects missing, forged or duplicated options %j", (selected) => {
  expect(() => optionPrice(groups, selected)).toThrow();
});
it("preserves absent fields when patching a product", () => {
  expect(productEditInput.parse({ version: 1, title: "Rename" })).toEqual({
    version: 1,
    title: "Rename",
  });
});
it("rejects client-owned payment or pricing fields", () => {
  expect(
    checkoutInput.safeParse({
      cartId: crypto.randomUUID(),
      version: 1,
      delivery: "pickup",
      expectedTotalMinor: 10,
      idempotencyKey: "command-key",
      status: "paid",
    }).success,
  ).toBe(false);
});
it.each([-1, Infinity, NaN, 1.5, 1000000000001])(
  "rejects invalid minor currency amount %s",
  (amount) => {
    expect(
      variantInput.safeParse({
        productId: crypto.randomUUID(),
        sku: "sku",
        title: "Title",
        priceMinor: amount,
      }).success,
    ).toBe(false);
  },
);
it("bounds query size and offset", () => {
  expect(pageInput.safeParse({ limit: 101 }).success).toBe(false);
  expect(pageInput.safeParse({ offset: -1 }).success).toBe(false);
});
it("rejects a percentage above 100% or backwards schedule", () => {
  const p = {
    name: "Sale",
    kind: "percent",
    amount: 10001,
    startsAt: "2026-01-02T00:00:00Z",
    endsAt: "2026-01-01T00:00:00Z",
  };
  expect(promotionInput.safeParse(p).success).toBe(false);
});
it("rejects unsafe subtotal overflow", () => {
  expect(() => calculatePrice(1e15, 0, null, [])).toThrow();
});
