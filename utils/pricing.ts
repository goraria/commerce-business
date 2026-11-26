import { fail } from "@/lib/errors";
export interface OptionGroup {
  code: string;
  min: number;
  max: number;
  choices: Array<{ code: string; priceMinor: number }>;
}
export function optionPrice(
  groups: OptionGroup[],
  selected: Record<string, string[]>,
) {
  if (Object.keys(selected).some((key) => !groups.some((g) => g.code === key)))
    fail(422, "unknown_option_group");
  let amount = 0;
  for (const g of groups) {
    const choices = selected[g.code] ?? [];
    if (
      new Set(choices).size !== choices.length ||
      choices.length < g.min ||
      choices.length > g.max
    )
      fail(422, "invalid_option_selection");
    for (const code of choices) {
      const c = g.choices.find((c) => c.code === code);
      if (!c) fail(422, "unknown_option");
      amount += Number(c.priceMinor);
    }
  }
  return amount;
}
export function roundRatio(
  amount: number,
  numerator: number,
  denominator = 10000,
) {
  if (
    ![amount, numerator, denominator].every(Number.isSafeInteger) ||
    amount < 0 ||
    numerator < 0 ||
    denominator <= 0
  )
    fail(422, "invalid_money");
  return Number(
    (BigInt(amount) * BigInt(numerator) + BigInt(Math.floor(denominator / 2))) /
      BigInt(denominator),
  );
}
export function calculatePrice(
  subtotalMinor: number,
  shippingMinor: number,
  promotion: {
    kind: string;
    amount: number;
    maxDiscountMinor: number | null;
  } | null,
  taxes: Array<{ basisPoints: number; inclusive: boolean }>,
) {
  if (
    ![subtotalMinor, shippingMinor].every(
      (n) => Number.isSafeInteger(n) && n >= 0 && n <= 1_000_000_000_000,
    )
  )
    fail(422, "price_overflow");
  let discountMinor = promotion
    ? promotion.kind === "percent"
      ? roundRatio(subtotalMinor, Number(promotion.amount))
      : Number(promotion.amount)
    : 0;
  if (
    promotion?.maxDiscountMinor !== null &&
    promotion?.maxDiscountMinor !== undefined
  )
    discountMinor = Math.min(discountMinor, Number(promotion.maxDiscountMinor));
  discountMinor = Math.min(discountMinor, subtotalMinor);
  const discounted = subtotalMinor - discountMinor;
  const inclusiveRate = taxes
    .filter((t) => t.inclusive)
    .reduce((n, t) => n + t.basisPoints, 0);
  const inclusiveTaxMinor = inclusiveRate
    ? roundRatio(discounted, inclusiveRate, 10000 + inclusiveRate)
    : 0;
  const taxMinor = taxes
    .filter((t) => !t.inclusive)
    .reduce(
      (n, t) => n + roundRatio(discounted - inclusiveTaxMinor, t.basisPoints),
      0,
    );
  const totalMinor = discounted + taxMinor + shippingMinor;
  if (!Number.isSafeInteger(totalMinor) || totalMinor > 1_000_000_000_000)
    fail(422, "price_overflow");
  return {
    subtotalMinor,
    shippingMinor,
    discountMinor,
    taxMinor,
    inclusiveTaxMinor,
    totalMinor,
  };
}
