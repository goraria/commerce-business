import { sql } from "drizzle-orm";
import { rows, fail, merchantWrite } from "@/services/helper";
import type { Actor } from "@/types/auth";
import type { taxInput, promotionInput, pageInput } from "@/schemas/commerce";
import type { z } from "@gorth-com/structure/cores/zod";
export async function editTax(
  a: Actor,
  m: string,
  id: string,
  p: z.infer<typeof taxInput>,
) {
  return merchantWrite(a, m, ["finance"], async (tx) => {
    const r = await rows(
      sql`UPDATE commerce.tax SET name=${p.name},country=${p.country},basis_points=${p.basisPoints},inclusive=${p.inclusive},active=${p.active} WHERE id=${id}::uuid AND merchant_id=${m}::uuid RETURNING *`,
      tx,
    );
    if (!r.length) fail(404, "tax_not_found");
    return r[0];
  });
}
export async function editPromotion(
  a: Actor,
  m: string,
  id: string,
  p: z.infer<typeof promotionInput>,
) {
  return merchantWrite(a, m, ["finance"], async (tx) => {
    const [old] = await rows(
      sql`SELECT * FROM commerce.promotion WHERE id=${id}::uuid AND merchant_id=${m}::uuid FOR UPDATE`,
      tx,
    );
    if (!old) fail(404, "promotion_not_found");
    if (old.used > 0) fail(409, "promotion_already_redeemed");
    return (
      await rows(
        sql`UPDATE commerce.promotion SET name=${p.name},code=${p.code},kind=${p.kind},amount=${p.amount},min_subtotal_minor=${p.minSubtotalMinor},max_discount_minor=${p.maxDiscountMinor},starts_at=${p.startsAt}::timestamptz,ends_at=${p.endsAt}::timestamptz,"limit"=${p.limit},per_customer_limit=${p.perCustomerLimit} WHERE id=${id}::uuid RETURNING *`,
        tx,
      )
    )[0];
  });
}
export async function createTax(
  a: Actor,
  m: string,
  p: z.infer<typeof taxInput>,
) {
  return merchantWrite(
    a,
    m,
    ["finance"],
    async (tx) =>
      (
        await rows(
          sql`INSERT INTO commerce.tax(merchant_id,name,country,basis_points,inclusive,active) VALUES(${m}::uuid,${p.name},${p.country},${p.basisPoints},${p.inclusive},${p.active}) RETURNING *`,
          tx,
        )
      )[0],
  );
}
export async function createPromotion(
  a: Actor,
  m: string,
  p: z.infer<typeof promotionInput>,
) {
  return merchantWrite(
    a,
    m,
    ["finance"],
    async (tx) =>
      (
        await rows(
          sql`INSERT INTO commerce.promotion(merchant_id,name,code,kind,amount,min_subtotal_minor,max_discount_minor,starts_at,ends_at,"limit",per_customer_limit) VALUES(${m}::uuid,${p.name},${p.code},${p.kind},${p.amount},${p.minSubtotalMinor},${p.maxDiscountMinor},${p.startsAt}::timestamptz,${p.endsAt}::timestamptz,${p.limit},${p.perCustomerLimit}) RETURNING *`,
          tx,
        )
      )[0],
  );
}
export async function listTax(
  a: Actor,
  m: string,
  p: z.infer<typeof pageInput>,
) {
  return merchantWrite(a, m, ["finance", "viewer"], (tx) =>
    rows(
      sql`SELECT * FROM commerce.tax WHERE merchant_id=${m}::uuid ORDER BY id LIMIT ${p.limit} OFFSET ${p.offset}`,
      tx,
    ),
  );
}
export async function listPromotion(
  a: Actor,
  m: string,
  p: z.infer<typeof pageInput>,
) {
  return merchantWrite(a, m, ["finance", "viewer"], (tx) =>
    rows(
      sql`SELECT * FROM commerce.promotion WHERE merchant_id=${m}::uuid ORDER BY starts_at DESC,id LIMIT ${p.limit} OFFSET ${p.offset}`,
      tx,
    ),
  );
}
