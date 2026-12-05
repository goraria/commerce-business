import { and, eq, gt, ne, sql } from "drizzle-orm";
import { database } from "@/database";
import { fulfillments, fulfillmentItems, orderItems, orders } from "@/database/schema";
import { rawDatabaseColumns, rawCheckStorePermission } from "@/models/index"
import { fail } from "@/lib/errors"
import { rawRequireOrderById } from "@/models/order"
import { rawEmit } from "@/models/outbox"
import { rawStatusEvent } from "@/models/status-event"
import type { Actor } from "@/utils/interface";
import type { fulfillmentInput, trackingInput } from "@/schemas/commerce";
import type { z } from "@gorth-com/structure/cores/zod";
export async function rawCreateFulfillment(
  a: Actor,
  id: string,
  p: z.infer<typeof fulfillmentInput>,
) {
  return database.transaction(async (tx) => {
    const [h] = await tx.select({ merchantId: orders.merchantId, storeId: orders.storeId })
      .from(orders).where(eq(orders.id, id));
    if (!h) fail(404, "order_not_found");
    await rawCheckStorePermission(
      a,
      h.merchantId,
      h.storeId,
      ["fulfillment"],
      tx,
    );
    const o = await rawRequireOrderById(id, tx);
    if (
      !["confirmed", "processing"].includes(o.status) ||
      !["paid", "partially_refunded"].includes(o.payment_status)
    )
      fail(409, "order_not_fulfillable");
    for (const line of p.items) {
      const [item] = await tx.select({ quantity: orderItems.quantity }).from(orderItems)
        .where(and(eq(orderItems.id, line.itemId), eq(orderItems.orderId, id)));
      if (!item) fail(404, "item_not_found");
      const [allocated] = await tx.select({ quantity: sql<number>`coalesce(sum(${fulfillmentItems.quantity}),0)::int` })
        .from(fulfillmentItems).innerJoin(fulfillments, eq(fulfillments.id, fulfillmentItems.fulfillmentId))
        .where(and(eq(fulfillmentItems.itemId, line.itemId), ne(fulfillments.status, "cancelled")));
      if (allocated!.quantity + line.quantity > item.quantity)
        fail(409, "fulfillment_quantity_exceeded");
    }
    const [f] = await tx.insert(fulfillments).values({ orderId: id, carrier: p.carrier ?? null, trackingCode: p.trackingCode ?? null })
      .returning({ ...rawDatabaseColumns(fulfillments), id: fulfillments.id });
    for (const line of p.items)
      await tx.insert(fulfillmentItems).values({ fulfillmentId: f!.id, itemId: line.itemId, quantity: line.quantity });
    await tx.update(orders).set({ status: "processing", version: sql`${orders.version}+1` }).where(eq(orders.id, id));
    await rawStatusEvent(tx, id, "processing", a.id);
    await rawEmit(tx, o.merchant_id, "commerce.fulfillment.created", f!.id);
    return f;
  });
}
export async function rawUpdateTracking(
  a: Actor,
  id: string,
  p: z.infer<typeof trackingInput>,
) {
  return database.transaction(async (tx) => {
    const [h] = await tx.select({ orderId: fulfillments.orderId, merchantId: orders.merchantId, storeId: orders.storeId })
      .from(fulfillments).innerJoin(orders, eq(orders.id, fulfillments.orderId)).where(eq(fulfillments.id, id));
    if (!h) fail(404, "fulfillment_not_found");
    await rawCheckStorePermission(
      a,
      h.merchantId,
      h.storeId,
      ["fulfillment"],
      tx,
    );
    await rawRequireOrderById(h.orderId, tx);
    const [f] = await tx.select().from(fulfillments).where(eq(fulfillments.id, id)).for("update");
    if (f!.version !== p.version) fail(409, "version_conflict");
    if (!(
      (f!.status === "packing" &&
        ["shipped", "cancelled"].includes(p.status)) ||
      (f!.status === "shipped" && p.status === "delivered")
    ))
      fail(409, "invalid_fulfillment_transition");
    const event = {
      status: p.status,
      at: new Date().toISOString(),
      actorId: a.id,
    };
    const [result] = await tx.update(fulfillments).set({
      status: p.status, carrier: p.carrier ?? f!.carrier, trackingCode: p.trackingCode ?? f!.trackingCode,
      events: sql`${fulfillments.events} || ${JSON.stringify([event])}::jsonb`, version: sql`${fulfillments.version}+1`,
    }).where(eq(fulfillments.id, id)).returning(rawDatabaseColumns(fulfillments));
    const delivered = tx.select({ total: sql<number>`coalesce(sum(${fulfillmentItems.quantity}),0)` })
      .from(fulfillmentItems).innerJoin(fulfillments, eq(fulfillments.id, fulfillmentItems.fulfillmentId))
      .where(and(eq(fulfillmentItems.itemId, orderItems.id), eq(fulfillments.status, "delivered")));
    const missing = await tx.select({ id: orderItems.id }).from(orderItems)
      .where(and(eq(orderItems.orderId, h.orderId), gt(orderItems.quantity, sql`(${delivered})`))).limit(1);
    if (!missing.length) {
      await tx.update(orders).set({ status: "completed", version: sql`${orders.version}+1` }).where(eq(orders.id, h.orderId));
      await rawStatusEvent(tx, h.orderId, "completed", a.id);
    }
    await rawEmit(tx, h.merchantId, "commerce.fulfillment." + p.status, id);
    return result;
  });
}
