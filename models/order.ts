import { and, desc, eq, gt, inArray, ne, or, sql } from "drizzle-orm";
import { type Executor, database } from "@/database";
import {
  balances,
  carts,
  customers,
  fulfillmentItems,
  fulfillments,
  movements,
  orderItems,
  orders,
  payments,
  promotions,
  reservations,
  returns,
  statusEvents,
  warehouses,
} from "@/database/schema";
import { fail } from "@/lib/errors";
import {
  rawDatabaseColumns,
  rawCheckOrderRead,
  rawCheckMerchantPermission,
  rawFingerprint,
  rawCheckStorePermission,
  rawCheckMerchantRead,
  rawStorePermissionPredicate,
} from "@/models/index";
import { rawRequireMerchantProfileById } from "@/models/merchant-profile";
import { rawEnsureCustomerByActor } from "@/models/customer";
import { rawEmit } from "@/models/outbox";
import { rawStatusEvent } from "@/models/status-event";
import { rawCheckCart, rawQuoteInTransaction } from "@/models/cart";
import { type Actor } from "@/utils/interface";
import {
  type checkoutInput,
  type paymentInput,
  type pageInput,
  type returnInput,
  type returnDecisionInput,
  type refundInput,
} from "@/schemas/commerce";
import { type z } from "@gorth-com/structure/cores/zod";
import { roundRatio } from "@/utils/pricing";

const orderFields = {
  ...rawDatabaseColumns(orders),
  id: orders.id,
  merchant_id: orders.merchantId,
  store_id: orders.storeId,
  customer_id: orders.customerId,
  currency: orders.currency,
  status: orders.status,
  payment_status: orders.paymentStatus,
  version: orders.version,
  expires_at: orders.expiresAt,
  created_at: orders.createdAt,
  promotion_id: orders.promotionId,
  note: orders.note,
  fingerprint: orders.fingerprint,
  refund_reference: orders.refundReference,
  total_minor: sql<string>`${orders.totalMinor}::text`,
  subtotal_minor: sql<string>`${orders.subtotalMinor}::text`,
  shipping_minor: sql<string>`${orders.shippingMinor}::text`,
  refunded_minor: sql<string>`${orders.refundedMinor}::text`,
};
const reservationFields = {
  ...rawDatabaseColumns(reservations),
  id: reservations.id,
  variant_id: reservations.variantId,
  warehouse_id: reservations.warehouseId,
  quantity: reservations.quantity,
};
const returnFields = {
  ...rawDatabaseColumns(returns),
  id: returns.id,
  order_id: returns.orderId,
  item_id: returns.itemId,
  status: returns.status,
  version: returns.version,
  quantity: returns.quantity,
  refund_reference: returns.refundReference,
  refund_amount_minor: sql<string | null>`${returns.refundAmountMinor}::text`,
};
export async function rawCheckout(a: Actor, p: z.infer<typeof checkoutInput>) {
  return database.transaction(async (tx) => {
    const [hint] = await tx
      .select({ merchant_id: carts.merchantId })
      .from(carts)
      .where(eq(carts.id, p.cartId));
    if (!hint) fail(404, "cart_not_found");
    await rawRequireMerchantProfileById(hint.merchant_id, tx);
    const c = await rawEnsureCustomerByActor(a, tx),
      hash = rawFingerprint(p);
    const [old] = await tx
      .select(orderFields)
      .from(orders)
      .where(
        and(
          eq(orders.customerId, c.id),
          eq(orders.merchantId, hint.merchant_id),
          eq(orders.idempotencyKey, p.idempotencyKey),
        ),
      );
    if (old) {
      if (old.fingerprint !== hash) fail(409, "idempotency_conflict");
      return old;
    }
    await rawCheckCart(a, p.cartId, tx, p.version);
    const q = await rawQuoteInTransaction(a, p, tx);
    if (q.totals.totalMinor !== p.expectedTotalMinor)
      fail(409, "price_changed");
    const [o] = await tx
      .insert(orders)
      .values({
        merchantId: q.cart.merchant_id,
        storeId: q.cart.store_id,
        customerId: c.id,
        cartId: p.cartId,
        currency: q.currency,
        subtotalMinor: q.totals.subtotalMinor,
        discountMinor: q.totals.discountMinor,
        taxMinor: q.totals.taxMinor,
        shippingMinor: q.totals.shippingMinor,
        totalMinor: q.totals.totalMinor,
        address: q.address,
        pricingSnapshot: {
          totals: q.totals,
          taxes: q.taxes,
          promotion: q.promotion,
        },
        promotionId: q.promotion?.id ?? null,
        idempotencyKey: p.idempotencyKey,
        fingerprint: hash,
        expiresAt: sql`now()+interval '15 minutes'`,
      })
      .returning(orderFields);
    if (p.note) {
      await tx.update(orders).set({ note: p.note }).where(eq(orders.id, o!.id));
      o!.note = p.note;
    }
    for (const line of q.items) {
      const [item] = await tx
        .insert(orderItems)
        .values({
          orderId: o!.id,
          variantId: line.variant_id,
          sku: line.sku,
          title: line.title,
          quantity: line.quantity,
          unitMinor: line.unitMinor,
          choices: line.choices,
          stockManaged: line.stockManaged,
        })
        .returning({ id: orderItems.id });
      if (line.stockManaged) {
        let remaining = line.quantity;
        const stock = await tx
          .select({
            warehouse_id: balances.warehouseId,
            on_hand: balances.onHand,
            reserved: balances.reserved,
          })
          .from(balances)
          .innerJoin(warehouses, eq(warehouses.id, balances.warehouseId))
          .where(
            and(
              eq(balances.variantId, line.variant_id),
              eq(warehouses.merchantId, q.cart.merchant_id),
              eq(warehouses.storeId, q.cart.store_id),
              eq(warehouses.active, true),
              gt(balances.onHand, balances.reserved),
            ),
          )
          .orderBy(balances.warehouseId)
          .for("update", { of: balances });
        for (const balance of stock) {
          if (!remaining) break;
          const take = Math.min(remaining, balance.on_hand - balance.reserved);
          await tx
            .update(balances)
            .set({ reserved: sql`${balances.reserved}+${take}` })
            .where(
              and(
                eq(balances.warehouseId, balance.warehouse_id),
                eq(balances.variantId, line.variant_id),
              ),
            );
          await tx
            .insert(reservations)
            .values({
              orderId: o!.id,
              itemId: item!.id,
              warehouseId: balance.warehouse_id,
              variantId: line.variant_id,
              quantity: take,
            });
          remaining -= take;
        }
        if (remaining) fail(409, "insufficient_inventory");
      }
    }
    if (q.promotion)
      await tx
        .update(promotions)
        .set({ used: sql`${promotions.used}+1` })
        .where(eq(promotions.id, q.promotion.id));
    await tx
      .update(carts)
      .set({ status: "converted", version: sql`${carts.version}+1` })
      .where(eq(carts.id, p.cartId));
    await rawStatusEvent(tx, o!.id, "awaiting_payment", a.id);
    await rawEmit(tx, q.cart.merchant_id, "commerce.order.created", o!.id, {
      currency: q.currency,
      totalMinor: q.totals.totalMinor,
    });
    return o;
  });
}

export async function rawGetOrder(a: Actor, id: string) {
  return database.transaction(async (tx) => {
    const [h] = await tx
      .select({ merchant_id: orders.merchantId })
      .from(orders)
      .where(eq(orders.id, id));
    if (!h) fail(404, "order_not_found");
    await rawRequireMerchantProfileById(h.merchant_id, tx, false);
    const o = await rawRequireOrderById(id, tx);
    await rawCheckOrderRead(a, o, tx);
    return {
      ...o,
      items: await tx
        .select({
          ...rawDatabaseColumns(orderItems),
          stock_managed: orderItems.stockManaged,
          unit_minor: sql<string>`${orderItems.unitMinor}::text`,
          quantity: orderItems.quantity,
        })
        .from(orderItems)
        .where(eq(orderItems.orderId, id))
        .orderBy(orderItems.id),
      history: await tx
        .select({
          status: statusEvents.status,
          created_at: statusEvents.createdAt,
        })
        .from(statusEvents)
        .where(eq(statusEvents.orderId, id))
        .orderBy(statusEvents.createdAt, statusEvents.id),
      fulfillments: await tx
        .select({ ...rawDatabaseColumns(fulfillments) })
        .from(fulfillments)
        .where(eq(fulfillments.orderId, id))
        .orderBy(fulfillments.createdAt, fulfillments.id),
      returns: await tx
        .select(returnFields)
        .from(returns)
        .where(eq(returns.orderId, id))
        .orderBy(returns.createdAt, returns.id),
      payments: await tx
        .select({
          id: payments.externalId,
          amount_minor: sql<string>`${payments.amountMinor}::text`,
          currency: payments.currency,
        })
        .from(payments)
        .where(eq(payments.orderId, id))
        .orderBy(payments.externalId),
    };
  });
}

// A merchant reader cannot charge a customer's order. Only that buyer can quote.
export async function rawPaymentQuote(a: Actor, id: string) {
  return database.transaction(async (tx) => {
    const o = await rawRequireOrderById(id, tx),
      c = await rawEnsureCustomerByActor(a, tx);
    if (o.customer_id !== c.id) fail(404, "order_not_found");
    return {
      orderId: o.id,
      subject: a.subject,
      amountMinor: Number(o.total_minor),
      currency: o.currency,
      payable:
        o.status === "awaiting_payment" &&
        o.payment_status === "unpaid" &&
        new Date(o.expires_at).getTime() > Date.now(),
    };
  });
}

export async function rawRefundQuote(
  a: Actor,
  paymentId: string,
  returnId: string,
) {
  return database.transaction(async (tx) => {
    const [r] = await tx
      .select({
        ...returnFields,
        merchant_id: orders.merchantId,
        store_id: orders.storeId,
        currency: orders.currency,
        payment_id: payments.externalId,
      })
      .from(returns)
      .innerJoin(orders, eq(orders.id, returns.orderId))
      .innerJoin(payments, eq(payments.orderId, orders.id))
      .where(and(eq(returns.id, returnId), eq(payments.externalId, paymentId)));
    if (!r) fail(404, "return_not_found");
    await rawCheckStorePermission(
      a,
      r.merchant_id,
      r.store_id,
      ["finance"],
      tx,
    );
    if (!["received", "refunded"].includes(r.status) || !r.refund_amount_minor)
      fail(409, "return_not_refundable");
    return {
      returnId: r.id,
      paymentId: r.payment_id,
      subject: a.subject,
      amountMinor: Number(r.refund_amount_minor),
      currency: r.currency,
    };
  });
}

export async function rawFailPayment(id: string) {
  return database.transaction(async (tx) => {
    const o = await rawRequireOrderById(id, tx);
    if (o.status === "awaiting_payment" && o.payment_status === "unpaid")
      await rawReleaseOrder(o, "cancelled", tx, null);
    return { released: true };
  });
}

export async function rawSettlePaymentRefund(
  id: string,
  p: z.infer<typeof paymentInput>,
) {
  return database.transaction(async (tx) => {
    const o = await rawRequireOrderById(id, tx);
    const [capture] = await tx
      .select({
        ...rawDatabaseColumns(payments),
        order_id: payments.orderId,
        amount_minor: sql<string>`${payments.amountMinor}::text`,
        currency: payments.currency,
        external_id: payments.externalId,
      })
      .from(payments)
      .where(
        and(eq(payments.orderId, id), eq(payments.externalId, p.externalId)),
      );
    if (
      !capture ||
      o.currency !== p.currency ||
      p.amountMinor > Number(o.total_minor)
    )
      fail(422, "refund_mismatch");
    if (p.amountMinor <= Number(o.refunded_minor)) return { duplicate: true };
    await tx
      .update(orders)
      .set({
        refundedMinor: p.amountMinor,
        paymentStatus:
          p.amountMinor === Number(o.total_minor)
            ? "refunded"
            : "partially_refunded",
        version: sql`${orders.version}+1`,
      })
      .where(eq(orders.id, id));
    // Physical goods are restocked only by the received-return workflow.
    await rawEmit(tx, o.merchant_id, "commerce.payment.refunded", id, {
      amountMinor: p.amountMinor,
      currency: p.currency,
    });
    return { refunded: true };
  });
}

export async function rawListOrder(a: Actor, p: z.infer<typeof pageInput>) {
  return database
    .select({
      id: orders.id,
      merchant_id: orders.merchantId,
      currency: orders.currency,
      status: orders.status,
      payment_status: orders.paymentStatus,
      total_minor: sql<string>`${orders.totalMinor}::text`,
      created_at: orders.createdAt,
      total: sql<number>`count(*) over()::int`,
    })
    .from(orders)
    .innerJoin(customers, eq(customers.id, orders.customerId))
    .where(eq(customers.userId, a.id))
    .orderBy(desc(orders.createdAt), orders.id)
    .limit(p.limit)
    .offset(p.offset);
}

export async function rawListMerchantOrder(
  a: Actor,
  m: string,
  p: z.infer<typeof pageInput>,
) {
  return database.transaction(async (tx) => {
    await rawCheckMerchantRead(a, m, tx);
    return tx
      .select({ ...orderFields, total: sql<number>`count(*) over()::int` })
      .from(orders)
      .where(
        and(
          eq(orders.merchantId, m),
          rawStorePermissionPredicate(
            a,
            sql`${orders.merchantId}`,
            sql`${orders.storeId}`,
            ["fulfillment", "finance", "support", "read"],
          ),
        ),
      )
      .orderBy(desc(orders.createdAt), orders.id)
      .limit(p.limit)
      .offset(p.offset);
  });
}

export async function rawReleaseOrder(
  o: Record<string, any>,
  status: "cancelled" | "expired",
  tx: Executor,
  actorId: string | null,
) {
  const reserved = await tx
    .select(reservationFields)
    .from(reservations)
    .where(
      and(eq(reservations.orderId, o.id), eq(reservations.status, "reserved")),
    )
    .orderBy(reservations.warehouseId, reservations.variantId)
    .for("update");
  for (const r of reserved)
    await tx
      .update(balances)
      .set({ reserved: sql`${balances.reserved}-${r.quantity}` })
      .where(
        and(
          eq(balances.warehouseId, r.warehouse_id),
          eq(balances.variantId, r.variant_id),
        ),
      );
  await tx
    .update(reservations)
    .set({ status: "released" })
    .where(
      and(eq(reservations.orderId, o.id), eq(reservations.status, "reserved")),
    );
  if (o.promotion_id)
    await tx
      .update(promotions)
      .set({ used: sql`greatest(${promotions.used}-1,0)` })
      .where(eq(promotions.id, o.promotion_id));
  await tx
    .update(orders)
    .set({ status: status, version: sql`${orders.version}+1` })
    .where(eq(orders.id, o.id));
  await rawStatusEvent(tx, o.id, status, actorId);
  await rawEmit(tx, o.merchant_id, "commerce.order." + status, o.id);
}

export async function rawCancelOrder(
  a: Actor,
  id: string,
  version: number,
  reason?: string,
) {
  return database.transaction(async (tx) => {
    const [h] = await tx
      .select({ merchant_id: orders.merchantId })
      .from(orders)
      .where(eq(orders.id, id));
    if (!h) fail(404, "order_not_found");
    await rawRequireMerchantProfileById(h.merchant_id, tx, false);
    const o = await rawRequireOrderById(id, tx);
    const c = await rawEnsureCustomerByActor(a, tx);
    if (c.id !== o.customer_id)
      await rawCheckStorePermission(
        a,
        o.merchant_id,
        o.store_id,
        ["support"],
        tx,
      );
    if (o.version !== version) fail(409, "version_conflict");
    if (o.status !== "awaiting_payment" || o.payment_status !== "unpaid")
      fail(409, "order_not_cancellable");
    await rawReleaseOrder(o, "cancelled", tx, a.id);
    if (reason)
      await tx
        .update(orders)
        .set({ cancellationReason: reason })
        .where(eq(orders.id, id));
    return { cancelled: true };
  });
}

export async function rawConfirmPayment(
  id: string,
  p: z.infer<typeof paymentInput>,
) {
  return database.transaction(async (tx) => {
    const [h] = await tx
      .select({ merchant_id: orders.merchantId })
      .from(orders)
      .where(eq(orders.id, id));
    if (!h) fail(404, "order_not_found");
    await rawRequireMerchantProfileById(h.merchant_id, tx, false);
    const o = await rawRequireOrderById(id, tx);
    const [previous] = await tx
      .select({
        ...rawDatabaseColumns(payments),
        order_id: payments.orderId,
        amount_minor: sql<string>`${payments.amountMinor}::text`,
        currency: payments.currency,
        external_id: payments.externalId,
      })
      .from(payments)
      .where(
        or(
          eq(payments.externalId, p.externalId),
          eq(payments.eventId, p.eventId),
        ),
      );
    if (previous) {
      if (
        previous.order_id !== id ||
        Number(previous.amount_minor) !== p.amountMinor ||
        previous.currency !== p.currency ||
        previous.external_id !== p.externalId
      )
        fail(409, "payment_reference_conflict");
      return {
        confirmed: !["refund_pending", "refunded"].includes(o.payment_status),
        refundRequired: o.payment_status === "refund_pending",
        duplicate: true,
      };
    }
    if (Number(o.total_minor) !== p.amountMinor || o.currency !== p.currency)
      fail(422, "payment_amount_mismatch");
    if (o.payment_status !== "unpaid") fail(409, "payment_cannot_confirm");
    if (
      ["cancelled", "expired"].includes(o.status) ||
      (o.status === "awaiting_payment" &&
        new Date(o.expires_at).getTime() <= Date.now())
    ) {
      if (o.status === "awaiting_payment")
        await rawReleaseOrder(o, "expired", tx, null);
      await tx
        .insert(payments)
        .values({
          orderId: id,
          externalId: p.externalId,
          eventId: p.eventId,
          amountMinor: p.amountMinor,
          currency: p.currency,
        });
      await tx
        .update(orders)
        .set({
          paymentStatus: "refund_pending",
          version: sql`${orders.version}+1`,
        })
        .where(eq(orders.id, id));
      await rawEmit(tx, o.merchant_id, "commerce.payment.refund_required", id, {
        externalId: p.externalId,
        amountMinor: p.amountMinor,
        currency: p.currency,
      });
      return { confirmed: false, refundRequired: true };
    }
    if (o.status !== "awaiting_payment") fail(409, "payment_cannot_confirm");
    const heldReservations = await tx
      .select(reservationFields)
      .from(reservations)
      .where(
        and(eq(reservations.orderId, id), eq(reservations.status, "reserved")),
      )
      .orderBy(reservations.warehouseId, reservations.variantId)
      .for("update");
    for (const r of heldReservations) {
      await tx
        .update(balances)
        .set({
          onHand: sql`${balances.onHand}-${r.quantity}`,
          reserved: sql`${balances.reserved}-${r.quantity}`,
        })
        .where(
          and(
            eq(balances.warehouseId, r.warehouse_id),
            eq(balances.variantId, r.variant_id),
          ),
        );
      await tx
        .insert(movements)
        .values({
          merchantId: o.merchant_id,
          warehouseId: r.warehouse_id,
          variantId: r.variant_id,
          quantity: -r.quantity,
          reason: "order_paid",
          commandKey: "consume:" + r.id,
          fingerprint: id,
        });
    }
    await tx
      .update(reservations)
      .set({ status: "consumed" })
      .where(
        and(eq(reservations.orderId, id), eq(reservations.status, "reserved")),
      );
    await tx
      .insert(payments)
      .values({
        orderId: id,
        externalId: p.externalId,
        eventId: p.eventId,
        amountMinor: p.amountMinor,
        currency: p.currency,
      });
    await tx
      .update(orders)
      .set({
        status: "confirmed",
        paymentStatus: "paid",
        version: sql`${orders.version}+1`,
      })
      .where(eq(orders.id, id));
    await rawStatusEvent(tx, id, "confirmed");
    await rawEmit(tx, o.merchant_id, "commerce.order.paid", id);
    return { confirmed: true };
  });
}

export async function rawCreateReturn(
  a: Actor,
  id: string,
  p: z.infer<typeof returnInput>,
) {
  return database.transaction(async (tx) => {
    const [h] = await tx
      .select({ merchant_id: orders.merchantId })
      .from(orders)
      .where(eq(orders.id, id));
    if (!h) fail(404, "order_not_found");
    await rawRequireMerchantProfileById(h.merchant_id, tx, false);
    const o = await rawRequireOrderById(id, tx),
      c = await rawEnsureCustomerByActor(a, tx);
    if (o.customer_id !== c.id) fail(404, "order_not_found");
    if (
      !["paid", "partially_refunded"].includes(o.payment_status) ||
      Date.now() - new Date(o.created_at).getTime() > 30 * 86400000
    )
      fail(409, "return_unavailable");
    const [item] = await tx
      .select({
        ...rawDatabaseColumns(orderItems),
        stock_managed: orderItems.stockManaged,
        unit_minor: sql<string>`${orderItems.unitMinor}::text`,
        quantity: orderItems.quantity,
      })
      .from(orderItems)
      .where(and(eq(orderItems.id, p.itemId), eq(orderItems.orderId, id)));
    if (!item) fail(404, "item_not_found");
    const [delivered] = await tx
      .select({
        quantity: sql<number>`coalesce(sum(${fulfillmentItems.quantity}),0)::int`,
      })
      .from(fulfillmentItems)
      .innerJoin(
        fulfillments,
        eq(fulfillments.id, fulfillmentItems.fulfillmentId),
      )
      .where(
        and(
          eq(fulfillmentItems.itemId, p.itemId),
          eq(fulfillments.status, "delivered"),
        ),
      );
    const [used] = await tx
      .select({ quantity: sql<number>`coalesce(sum(quantity),0)::int` })
      .from(returns)
      .where(and(eq(returns.itemId, p.itemId), ne(returns.status, "rejected")));
    if (p.quantity + used!.quantity > delivered!.quantity)
      fail(409, "return_quantity_exceeded");
    const [r] = await tx
      .insert(returns)
      .values({
        orderId: id,
        itemId: p.itemId,
        quantity: p.quantity,
        reason: p.reason,
      })
      .returning(returnFields);
    await rawEmit(tx, o.merchant_id, "commerce.return.requested", r!.id);
    return r;
  });
}

export async function rawDecideReturn(
  a: Actor,
  id: string,
  p: z.infer<typeof returnDecisionInput>,
) {
  return database.transaction(async (tx) => {
    const [hint] = await tx
      .select({
        order_id: returns.orderId,
        merchant_id: orders.merchantId,
        store_id: orders.storeId,
      })
      .from(returns)
      .innerJoin(orders, eq(orders.id, returns.orderId))
      .where(eq(returns.id, id));
    if (!hint) fail(404, "return_not_found");
    await rawCheckStorePermission(
      a,
      hint.merchant_id,
      hint.store_id,
      ["finance"],
      tx,
    );
    const o = await rawRequireOrderById(hint.order_id, tx);
    const [r] = await tx
      .select(returnFields)
      .from(returns)
      .where(eq(returns.id, id))
      .for("update");
    if (r!.version !== p.version) fail(409, "version_conflict");
    if (!(
      (r!.status === "requested" &&
        ["approved", "rejected"].includes(p.status)) ||
      (r!.status === "approved" && p.status === "received")
    ))
      fail(409, "invalid_return_transition");
    let amount: number | null = null;
    if (p.status === "received") {
      const [item] = await tx
        .select({
          ...rawDatabaseColumns(orderItems),
          stock_managed: orderItems.stockManaged,
          unit_minor: sql<string>`${orderItems.unitMinor}::text`,
          quantity: orderItems.quantity,
        })
        .from(orderItems)
        .where(eq(orderItems.id, r!.item_id));
      if (item!.stock_managed) {
        const stock = await tx
          .select(reservationFields)
          .from(reservations)
          .where(
            and(
              eq(reservations.itemId, r!.item_id),
              eq(reservations.status, "consumed"),
            ),
          )
          .orderBy(reservations.warehouseId, reservations.id);
        let remaining = r!.quantity;
        const [prior] = await tx
          .select({ quantity: sql<number>`coalesce(sum(quantity),0)::int` })
          .from(returns)
          .where(
            and(
              eq(returns.itemId, r!.item_id),
              ne(returns.id, id),
              inArray(returns.status, ["received", "refunded"]),
            ),
          );
        let skip = prior!.quantity;
        for (const s of stock) {
          const offset = Math.min(skip, s.quantity);
          skip -= offset;
          const take = Math.min(remaining, s.quantity - offset);
          if (!take) continue;
          remaining -= take;
          await tx
            .update(balances)
            .set({ onHand: sql`${balances.onHand}+${take}` })
            .where(
              and(
                eq(balances.warehouseId, s.warehouse_id),
                eq(balances.variantId, s.variant_id),
              ),
            );
          await tx
            .insert(movements)
            .values({
              merchantId: o.merchant_id,
              warehouseId: s.warehouse_id,
              variantId: s.variant_id,
              quantity: take,
              reason: "return_received",
              commandKey: "return:" + id + ":" + s.id,
              fingerprint: id,
            });
        }
        if (remaining) fail(409, "return_stock_mismatch");
      }
      amount =
        Number(o.subtotal_minor) === 0
          ? 0
          : roundRatio(
              Number(o.total_minor) - Number(o.shipping_minor),
              Number(item!.unit_minor) * r!.quantity,
              Number(o.subtotal_minor),
            );
    }
    const [updated] = await tx
      .update(returns)
      .set({
        status: p.status,
        refundAmountMinor: amount,
        version: sql`${returns.version}+1`,
      })
      .where(eq(returns.id, id))
      .returning(returnFields);
    await rawEmit(tx, o.merchant_id, "commerce.return." + p.status, id, {
      refundAmountMinor: amount,
    });
    return updated;
  });
}

export async function rawConfirmRefund(
  id: string,
  p: z.infer<typeof refundInput>,
) {
  return database.transaction(async (tx) => {
    const [h] = await tx
      .select({ order_id: returns.orderId, merchant_id: orders.merchantId })
      .from(returns)
      .innerJoin(orders, eq(orders.id, returns.orderId))
      .where(eq(returns.id, id));
    if (!h) fail(404, "return_not_found");
    await rawRequireMerchantProfileById(h.merchant_id, tx, false);
    const o = await rawRequireOrderById(h.order_id, tx),
      [r] = await tx
        .select(returnFields)
        .from(returns)
        .where(eq(returns.id, id))
        .for("update");
    if (r!.status === "refunded") {
      if (
        r!.refund_reference !== p.externalId ||
        Number(r!.refund_amount_minor) !== p.amountMinor ||
        o.currency !== p.currency
      )
        fail(409, "refund_reference_conflict");
      return { refunded: true, duplicate: true };
    }
    if (
      r!.status !== "received" ||
      Number(r!.refund_amount_minor) !== p.amountMinor ||
      o.currency !== p.currency
    )
      fail(422, "refund_mismatch");
    const [refunded] = await tx
      .select({ amount: sql<string>`coalesce(sum(refund_amount_minor),0)` })
      .from(returns)
      .where(and(eq(returns.orderId, o.id), eq(returns.status, "refunded")));
    if (
      Number(refunded!.amount) + p.amountMinor >
      Number(o.total_minor) - Number(o.shipping_minor)
    )
      fail(409, "refund_exceeds_paid");
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${"refund:" + p.externalId}))`,
    );
    if (
      (
        await tx
          .select({ id: returns.id })
          .from(returns)
          .where(eq(returns.refundReference, p.externalId))
          .unionAll(
            tx
              .select({ id: orders.id })
              .from(orders)
              .where(eq(orders.refundReference, p.externalId)),
          )
      ).length
    )
      fail(409, "refund_reference_conflict");
    await tx
      .update(returns)
      .set({
        status: "refunded",
        refundReference: p.externalId,
        version: sql`${returns.version}+1`,
      })
      .where(eq(returns.id, id));
    await tx
      .update(orders)
      .set({
        refundedMinor: sql`greatest(${orders.refundedMinor},${Number(refunded!.amount) + p.amountMinor})`,
        paymentStatus:
          Math.max(
            Number(o.refunded_minor),
            Number(refunded!.amount) + p.amountMinor,
          ) === Number(o.total_minor)
            ? "refunded"
            : "partially_refunded",
        version: sql`${orders.version}+1`,
      })
      .where(eq(orders.id, o.id));
    await rawEmit(tx, o.merchant_id, "commerce.return.refunded", id);
    return { refunded: true };
  });
}

export async function rawConfirmOrderRefund(
  id: string,
  p: z.infer<typeof refundInput>,
) {
  return database.transaction(async (tx) => {
    const [hint] = await tx
      .select({ merchant_id: orders.merchantId })
      .from(orders)
      .where(eq(orders.id, id));
    if (!hint) fail(404, "order_not_found");
    await rawRequireMerchantProfileById(hint.merchant_id, tx, false);
    const o = await rawRequireOrderById(id, tx);
    if (Number(o.total_minor) !== p.amountMinor || o.currency !== p.currency)
      fail(422, "refund_mismatch");
    if (o.payment_status === "refunded") {
      if (o.refund_reference !== p.externalId)
        fail(409, "refund_reference_conflict");
      return { refunded: true, duplicate: true };
    }
    if (o.payment_status !== "refund_pending") fail(409, "refund_not_pending");
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${"refund:" + p.externalId}))`,
    );
    if (
      (
        await tx
          .select({ id: returns.id })
          .from(returns)
          .where(eq(returns.refundReference, p.externalId))
          .unionAll(
            tx
              .select({ id: orders.id })
              .from(orders)
              .where(eq(orders.refundReference, p.externalId)),
          )
      ).length
    )
      fail(409, "refund_reference_conflict");
    await tx
      .update(orders)
      .set({
        paymentStatus: "refunded",
        refundedMinor: sql`${orders.totalMinor}`,
        refundReference: p.externalId,
        version: sql`${orders.version}+1`,
      })
      .where(eq(orders.id, id));
    await rawEmit(tx, o.merchant_id, "commerce.order.refunded", id);
    return { refunded: true };
  });
}

export async function rawRequireOrderById(id: string, tx: Executor) {
  const [o] = await tx
    .select(orderFields)
    .from(orders)
    .where(eq(orders.id, id))
    .for("update");
  if (!o) fail(404, "order_not_found");
  return o;
}
