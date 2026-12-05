import {
  and,
  count,
  eq,
  gt,
  isNull,
  lte,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import {
  addresses,
  cartItems,
  carts,
  customers,
  orders,
  promotions,
  taxes,
} from "@/database/schema";
import { database, type Executor, type Transaction } from "@/database";
import { rawDatabaseColumns } from "@/models/index";
import { fail } from "@/lib/errors";
import { rawEnsureCustomerByActor } from "@/models/customer";
import { rawRequireActiveStoreProfileByIdAndMerchantId } from "@/models/store-profile";
import { rawRequireMerchantProfileById } from "@/models/merchant-profile";
import { rawRequireVariantByIdAndMerchantId } from "@/models/variant";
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
  const [cart] = await tx
    .select({
      ...rawDatabaseColumns(carts),
      id: carts.id,
      merchant_id: carts.merchantId,
      customer_id: carts.customerId,
      store_id: carts.storeId,
      status: carts.status,
      version: carts.version,
    })
    .from(carts)
    .innerJoin(customers, eq(customers.id, carts.customerId))
    .where(and(eq(carts.id, id), eq(customers.userId, a.id)))
    .for("update", { of: carts });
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
      await tx
        .insert(carts)
        .values({ merchantId: m, storeId: p.storeId, customerId: c.id })
        .returning(rawDatabaseColumns(carts))
    )[0];
  });
}
export async function rawGetCart(a: Actor, id: string) {
  return database.transaction(async (tx) => {
    const c = await rawCheckCart(a, id, tx);
    return {
      ...c,
      items: await tx
        .select(rawDatabaseColumns(cartItems))
        .from(cartItems)
        .where(eq(cartItems.cartId, id))
        .orderBy(cartItems.id),
    };
  });
}
export async function rawSetCartItem(
  a: Actor,
  id: string,
  p: z.infer<typeof cartItemInput>,
) {
  return database.transaction(async (tx) => {
    const [hint] = await tx
      .select({ merchant_id: carts.merchantId })
      .from(carts)
      .where(eq(carts.id, id));
    if (!hint) fail(404, "cart_not_found");
    await rawRequireMerchantProfileById(hint.merchant_id, tx);
    const c = await rawCheckCart(a, id, tx, p.version),
      v = await rawRequireVariantByIdAndMerchantId(
        p.variantId,
        c.merchant_id,
        tx,
        true,
      );
    optionPrice(v.option_groups, p.choices);
    const count = await tx
      .select({ id: cartItems.id })
      .from(cartItems)
      .where(eq(cartItems.cartId, id))
      .limit(100);
    if (count.length >= 100) fail(422, "cart_item_limit");
    const [item] = await tx
      .insert(cartItems)
      .values({
        cartId: id,
        variantId: p.variantId,
        quantity: p.quantity,
        choices: p.choices,
      })
      .returning(rawDatabaseColumns(cartItems));
    await tx
      .update(carts)
      .set({ version: sql`${carts.version}+1` })
      .where(eq(carts.id, id));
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
    const r = await tx
      .delete(cartItems)
      .where(and(eq(cartItems.id, itemId), eq(cartItems.cartId, id)))
      .returning({ id: cartItems.id });
    if (!r.length) fail(404, "item_not_found");
    await tx
      .update(carts)
      .set({ version: sql`${carts.version}+1` })
      .where(eq(carts.id, id));
    return { removed: true };
  });
}
export async function rawQuoteInTransaction(
  a: Actor,
  p: z.infer<typeof quoteInput>,
  tx: Transaction,
) {
  const c = await rawCheckCart(a, p.cartId, tx),
    m = await rawRequireMerchantProfileById(c.merchant_id, tx),
    s = await rawRequireActiveStoreProfileByIdAndMerchantId(
      c.store_id,
      c.merchant_id,
      tx,
    );
  const lines = await tx
    .select({
      ...rawDatabaseColumns(cartItems),
      id: cartItems.id,
      variant_id: cartItems.variantId,
      quantity: cartItems.quantity,
      choices: sql<Record<string, string[]>>`${cartItems.choices}`,
    })
    .from(cartItems)
    .where(eq(cartItems.cartId, c.id))
    .orderBy(cartItems.variantId, cartItems.id);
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
    const v = await rawRequireVariantByIdAndMerchantId(
        line.variant_id,
        c.merchant_id,
        tx,
        true,
      ),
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
    const [ad] = await tx
      .select({
        recipient: addresses.recipient,
        phone: addresses.phone,
        line1: addresses.line1,
        city: addresses.city,
        country: addresses.country,
        postal_code: addresses.postalCode,
      })
      .from(addresses)
      .where(
        and(
          eq(addresses.id, p.addressId),
          eq(addresses.customerId, c.customer_id),
        ),
      );
    if (!ad) fail(404, "address_not_found");
    address = ad;
  } else address = { ...s.address, pickup: true };
  const candidates = await tx
    .select({
      ...rawDatabaseColumns(promotions),
      id: promotions.id,
      code: promotions.code,
      kind: promotions.kind,
      amount: sql<string>`${promotions.amount}::text`,
      max_discount_minor: sql<
        string | null
      >`${promotions.maxDiscountMinor}::text`,
      per_customer_limit: promotions.perCustomerLimit,
    })
    .from(promotions)
    .where(
      and(
        eq(promotions.merchantId, c.merchant_id),
        eq(promotions.active, true),
        lte(promotions.startsAt, sql`now()`),
        gt(promotions.endsAt, sql`now()`),
        lte(promotions.minSubtotalMinor, subtotal),
        or(isNull(promotions.limit), gt(promotions.limit, promotions.used)),
        or(
          isNull(promotions.code),
          eq(promotions.code, sql`${p.voucher ?? null}::text`),
        ),
      ),
    )
    .orderBy(promotions.id)
    .for("update");
  let promotion: Record<string, any> | null = null,
    best = 0;
  for (const candidate of candidates) {
    const [u] = await tx
      .select({ used: count() })
      .from(orders)
      .where(
        and(
          eq(orders.customerId, c.customer_id),
          eq(orders.promotionId, candidate.id),
          notInArray(orders.status, ["cancelled", "expired"]),
        ),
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
    const [u] = await tx
      .select({ used: count() })
      .from(orders)
      .where(
        and(
          eq(orders.customerId, c.customer_id),
          eq(orders.promotionId, v.id),
          notInArray(orders.status, ["cancelled", "expired"]),
        ),
      );
    if (u!.used >= v.per_customer_limit) fail(422, "voucher_limit");
    promotion = v;
  }
  const tax = await tx
    .select({
      ...rawDatabaseColumns(taxes),
      basis_points: taxes.basisPoints,
      inclusive: taxes.inclusive,
    })
    .from(taxes)
    .where(
      and(
        eq(taxes.merchantId, c.merchant_id),
        eq(taxes.country, String(address.country ?? "")),
        eq(taxes.active, true),
      ),
    )
    .orderBy(taxes.id);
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
    const [c] = await tx
      .select({ merchant_id: carts.merchantId })
      .from(carts)
      .where(eq(carts.id, p.cartId));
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
    const [hint] = await tx
      .select({ merchant_id: carts.merchantId })
      .from(carts)
      .where(eq(carts.id, id));
    if (!hint) fail(404, "cart_not_found");
    await rawRequireMerchantProfileById(hint.merchant_id, tx);
    const c = await rawCheckCart(a, id, tx, p.version),
      v = await rawRequireVariantByIdAndMerchantId(
        p.variantId,
        c.merchant_id,
        tx,
        true,
      );
    optionPrice(v.option_groups, p.choices);
    const r = await tx
      .update(cartItems)
      .set({ variantId: p.variantId, quantity: p.quantity, choices: p.choices })
      .where(and(eq(cartItems.id, itemId), eq(cartItems.cartId, id)))
      .returning(rawDatabaseColumns(cartItems));
    if (!r.length) fail(404, "item_not_found");
    await tx
      .update(carts)
      .set({ version: sql`${carts.version}+1` })
      .where(eq(carts.id, id));
    return r[0];
  });
}
