import { sql } from "drizzle-orm";
import { database, type Executor } from "@/database";
import { rawRows } from "@/models/index"
import { fail } from "@/lib/errors"
import { rawEnsureCustomerByActor } from "@/models/customer"
import { rawRequireActiveStoreProfileByIdAndMerchantId } from "@/models/store-profile"
import { rawRequireMerchantProfileById } from "@/models/merchant-profile"
import { rawRequireVariantByIdAndMerchantId } from "@/models/variant"
import { optionPrice, calculatePrice } from "@/utils/pricing";
import type { Actor } from "@/utils/interface";
import type { cartInput, cartItemInput, quoteInput } from "@/schemas/commerce";
import type { z } from "@gorth-com/structure/cores/zod";
export async function rawCheckCart(
  a: Actor,
  id: string,
  tx: Executor,
  version?: number,
) {
  const [cart] = await rawRows(
    sql`SELECT c.* FROM commerce.cart c JOIN commerce.customer cu ON cu.id=c.customer_id WHERE c.id=${id}::uuid AND cu.user_id=${a.id}::uuid FOR UPDATE OF c`,
    tx,
  );
  if (!cart) fail(404, "cart_not_found");
  if (cart.status !== "active") fail(409, "cart_not_active");
  if (version !== undefined && cart.version !== version)
    fail(409, "version_conflict");
  return cart;
}
export async function rawCreateCart(
  a: Actor,
  m: string,
  p: z.infer<typeof cartInput>,
) {
  return database.transaction(async (tx) => {
    await rawRequireMerchantProfileById(m, tx);
    await rawRequireActiveStoreProfileByIdAndMerchantId(p.storeId, m, tx);
    const c = await rawEnsureCustomerByActor(a, tx);
    return (
      await rawRows(
        sql`INSERT INTO commerce.cart(merchant_id,store_id,customer_id) VALUES(${m}::uuid,${p.storeId}::uuid,${c.id}::uuid) RETURNING *`,
        tx,
      )
    )[0];
  });
}
export async function rawGetCart(a: Actor, id: string) {
  return database.transaction(async (tx) => {
    const c = await rawCheckCart(a, id, tx);
    return {
      ...c,
      items: await rawRows(
        sql`SELECT * FROM commerce.cart_item WHERE cart_id=${id}::uuid ORDER BY id`,
        tx,
      ),
    };
  });
}
export async function rawSetCartItem(
  a: Actor,
  id: string,
  p: z.infer<typeof cartItemInput>,
) {
  return database.transaction(async (tx) => {
    const [hint] = await rawRows(
      sql`SELECT merchant_id FROM commerce.cart WHERE id=${id}::uuid`,
      tx,
    );
    if (!hint) fail(404, "cart_not_found");
    await rawRequireMerchantProfileById(hint.merchant_id, tx);
    const c = await rawCheckCart(a, id, tx, p.version),
      v = await rawRequireVariantByIdAndMerchantId(p.variantId, c.merchant_id, tx, true);
    optionPrice(v.option_groups, p.choices);
    const count = await rawRows(
      sql`SELECT id FROM commerce.cart_item WHERE cart_id=${id}::uuid`,
      tx,
    );
    if (count.length >= 100) fail(422, "cart_item_limit");
    const [item] = await rawRows(
      sql`INSERT INTO commerce.cart_item(cart_id,variant_id,quantity,choices) VALUES(${id}::uuid,${p.variantId}::uuid,${p.quantity},${JSON.stringify(p.choices)}::jsonb) RETURNING *`,
      tx,
    );
    await tx.execute(
      sql`UPDATE commerce.cart SET version=version+1 WHERE id=${id}::uuid`,
    );
    return item;
  });
}
export async function rawRemoveCartItem(
  a: Actor,
  id: string,
  itemId: string,
  version: number,
) {
  return database.transaction(async (tx) => {
    await rawCheckCart(a, id, tx, version);
    const r = await rawRows(
      sql`DELETE FROM commerce.cart_item WHERE id=${itemId}::uuid AND cart_id=${id}::uuid RETURNING id`,
      tx,
    );
    if (!r.length) fail(404, "item_not_found");
    await tx.execute(
      sql`UPDATE commerce.cart SET version=version+1 WHERE id=${id}::uuid`,
    );
    return { removed: true };
  });
}
export async function rawQuoteInTransaction(
  a: Actor,
  p: z.infer<typeof quoteInput>,
  tx: Executor,
) {
  const c = await rawCheckCart(a, p.cartId, tx),
    m = await rawRequireMerchantProfileById(c.merchant_id, tx),
    s = await rawRequireActiveStoreProfileByIdAndMerchantId(c.store_id, c.merchant_id, tx);
  const lines = await rawRows(
    sql`SELECT * FROM commerce.cart_item WHERE cart_id=${c.id}::uuid ORDER BY variant_id,id`,
    tx,
  );
  if (!lines.length) fail(422, "empty_cart");
  const items: Array<
    Record<string, any> & {
      variant_id: string;
      quantity: number;
      choices: Record<string, string[]>;
      sku: string;
      title: string;
      unitMinor: number;
      stockManaged: boolean;
    }
  > = [];
  let subtotal = 0;
  for (const line of lines) {
    const v = await rawRequireVariantByIdAndMerchantId(line.variant_id, c.merchant_id, tx, true),
      unit = Number(v.price_minor) + optionPrice(v.option_groups, line.choices);
    subtotal += unit * line.quantity;
    items.push({
      ...line,
      variant_id: String(line.variant_id),
      quantity: Number(line.quantity),
      choices: line.choices,
      sku: v.sku,
      title: v.product_title + " — " + v.title,
      unitMinor: unit,
      stockManaged: v.stock_managed,
    });
  }
  let address: Record<string, any> = {};
  if (p.delivery === "delivery") {
    if (!p.addressId) fail(422, "address_required");
    const [ad] = await rawRows(
      sql`SELECT recipient,phone,line1,city,country,postal_code FROM commerce.address WHERE id=${p.addressId}::uuid AND customer_id=${c.customer_id}::uuid`,
      tx,
    );
    if (!ad) fail(404, "address_not_found");
    address = ad;
  } else address = { ...s.address, pickup: true };
  const candidates = await rawRows(
    sql`SELECT * FROM commerce.promotion WHERE merchant_id=${c.merchant_id}::uuid AND active AND starts_at<=now() AND ends_at>now() AND min_subtotal_minor<=${subtotal} AND ("limit" IS NULL OR used<"limit") AND (code IS NULL OR code=${p.voucher ?? null}) ORDER BY id FOR UPDATE`,
    tx,
  );
  let promotion: Record<string, any> | null = null,
    best = 0;
  for (const candidate of candidates) {
    const [u] = await rawRows(
      sql`SELECT count(*)::int AS used FROM commerce."order" WHERE customer_id=${c.customer_id}::uuid AND promotion_id=${candidate.id}::uuid AND status NOT IN('cancelled','expired')`,
      tx,
    );
    if (u!.used >= candidate.per_customer_limit) continue;
    const discount = calculatePrice(
      subtotal,
      0,
      {
        kind: candidate.kind,
        amount: Number(candidate.amount),
        maxDiscountMinor:
          candidate.max_discount_minor === null
            ? null
            : Number(candidate.max_discount_minor),
      },
      [],
    ).discountMinor;
    if (discount > best) {
      best = discount;
      promotion = candidate;
    }
  }
  if (p.voucher && (!promotion || promotion.code !== p.voucher)) {
    const v = candidates.find((v) => v.code === p.voucher);
    if (!v) fail(422, "voucher_unavailable");
    const [u] = await rawRows(
      sql`SELECT count(*)::int AS used FROM commerce."order" WHERE customer_id=${c.customer_id}::uuid AND promotion_id=${v.id}::uuid AND status NOT IN('cancelled','expired')`,
      tx,
    );
    if (u!.used >= v.per_customer_limit) fail(422, "voucher_limit");
    promotion = v;
  }
  const tax = await rawRows(
    sql`SELECT * FROM commerce.tax WHERE merchant_id=${c.merchant_id}::uuid AND country=${String(address.country ?? "")} AND active ORDER BY id`,
    tx,
  );
  const totals = calculatePrice(
    subtotal,
    p.delivery === "delivery" ? Number(s.delivery_fee_minor) : 0,
    promotion
      ? {
          kind: promotion.kind,
          amount: Number(promotion.amount),
          maxDiscountMinor:
            promotion.max_discount_minor === null
              ? null
              : Number(promotion.max_discount_minor),
        }
      : null,
    tax.map((t) => ({ basisPoints: t.basis_points, inclusive: t.inclusive })),
  );
  return {
    cart: c,
    items,
    address,
    currency: m.currency,
    totals,
    promotion,
    taxes: tax,
  };
}
export async function rawQuoteCart(a: Actor, p: z.infer<typeof quoteInput>) {
  return database.transaction(async (tx) => {
    const [c] = await rawRows(
      sql`SELECT merchant_id FROM commerce.cart WHERE id=${p.cartId}::uuid`,
      tx,
    );
    if (!c) fail(404, "cart_not_found");
    await rawRequireMerchantProfileById(c.merchant_id, tx);
    const q = await rawQuoteInTransaction(a, p, tx);
    return {
      version: q.cart.version,
      currency: q.currency,
      ...q.totals,
      promotionId: q.promotion?.id ?? null,
      items: q.items,
    };
  });
}
export async function rawUpdateCartItem(
  a: Actor,
  id: string,
  itemId: string,
  p: z.infer<typeof cartItemInput>,
) {
  return database.transaction(async (tx) => {
    const [hint] = await rawRows(
      sql`SELECT merchant_id FROM commerce.cart WHERE id=${id}::uuid`,
      tx,
    );
    if (!hint) fail(404, "cart_not_found");
    await rawRequireMerchantProfileById(hint.merchant_id, tx);
    const c = await rawCheckCart(a, id, tx, p.version),
      v = await rawRequireVariantByIdAndMerchantId(p.variantId, c.merchant_id, tx, true);
    optionPrice(v.option_groups, p.choices);
    const r = await rawRows(
      sql`UPDATE commerce.cart_item SET variant_id=${p.variantId}::uuid,quantity=${p.quantity},choices=${JSON.stringify(p.choices)}::jsonb WHERE id=${itemId}::uuid AND cart_id=${id}::uuid RETURNING *`,
      tx,
    );
    if (!r.length) fail(404, "item_not_found");
    await tx.execute(
      sql`UPDATE commerce.cart SET version=version+1 WHERE id=${id}::uuid`,
    );
    return r[0];
  });
}
