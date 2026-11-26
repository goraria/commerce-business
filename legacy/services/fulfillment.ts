import { sql } from "drizzle-orm";
import { database } from "@/database";
import {
  rows,
  fail,
  checkOrder,
  checkStoreMember,
  emit,
  statusEvent,
} from "@/services/helper";
import type { Actor } from "@/types/auth";
import type { fulfillmentInput, trackingInput } from "@/schemas/commerce";
import type { z } from "@gorth-com/structure/cores/zod";
export async function createFulfillment(
  a: Actor,
  id: string,
  p: z.infer<typeof fulfillmentInput>,
) {
  return database.transaction(async (tx) => {
    const [h] = await rows(
      sql`SELECT merchant_id,store_id FROM commerce."order" WHERE id=${id}::uuid`,
      tx,
    );
    if (!h) fail(404, "order_not_found");
    await checkStoreMember(a, h.merchant_id, h.store_id, ["fulfillment"], tx);
    const o = await checkOrder(id, tx);
    if (
      !["confirmed", "processing"].includes(o.status) ||
      !["paid", "partially_refunded"].includes(o.payment_status)
    )
      fail(409, "order_not_fulfillable");
    for (const line of p.items) {
      const [item] = await rows(
        sql`SELECT * FROM commerce.order_item WHERE id=${line.itemId}::uuid AND order_id=${id}::uuid`,
        tx,
      );
      if (!item) fail(404, "item_not_found");
      const [allocated] = await rows(
        sql`SELECT coalesce(sum(fi.quantity),0)::int AS quantity FROM commerce.fulfillment_item fi JOIN commerce.fulfillment f ON f.id=fi.fulfillment_id WHERE fi.item_id=${line.itemId}::uuid AND f.status<>'cancelled'`,
        tx,
      );
      if (allocated!.quantity + line.quantity > item.quantity)
        fail(409, "fulfillment_quantity_exceeded");
    }
    const [f] = await rows(
      sql`INSERT INTO commerce.fulfillment(order_id,carrier,tracking_code) VALUES(${id}::uuid,${p.carrier ?? null},${p.trackingCode ?? null}) RETURNING *`,
      tx,
    );
    for (const line of p.items)
      await tx.execute(
        sql`INSERT INTO commerce.fulfillment_item(fulfillment_id,item_id,quantity) VALUES(${f!.id}::uuid,${line.itemId}::uuid,${line.quantity})`,
      );
    await tx.execute(
      sql`UPDATE commerce."order" SET status='processing',version=version+1 WHERE id=${id}::uuid`,
    );
    await statusEvent(tx, id, "processing", a.id);
    await emit(tx, o.merchant_id, "commerce.fulfillment.created", f!.id);
    return f;
  });
}
export async function updateTracking(
  a: Actor,
  id: string,
  p: z.infer<typeof trackingInput>,
) {
  return database.transaction(async (tx) => {
    const [h] = await rows(
      sql`SELECT f.order_id,o.merchant_id,o.store_id FROM commerce.fulfillment f JOIN commerce."order" o ON o.id=f.order_id WHERE f.id=${id}::uuid`,
      tx,
    );
    if (!h) fail(404, "fulfillment_not_found");
    await checkStoreMember(a, h.merchant_id, h.store_id, ["fulfillment"], tx);
    await checkOrder(h.order_id, tx);
    const [f] = await rows(
      sql`SELECT * FROM commerce.fulfillment WHERE id=${id}::uuid FOR UPDATE`,
      tx,
    );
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
    const [result] = await rows(
      sql`UPDATE commerce.fulfillment SET status=${p.status},carrier=${p.carrier ?? f!.carrier},tracking_code=${p.trackingCode ?? f!.tracking_code},events=events||${JSON.stringify([event])}::jsonb,version=version+1 WHERE id=${id}::uuid RETURNING *`,
      tx,
    );
    const missing = await rows(
      sql`SELECT oi.id FROM commerce.order_item oi WHERE oi.order_id=${h.order_id}::uuid AND oi.quantity>(SELECT coalesce(sum(fi.quantity),0) FROM commerce.fulfillment_item fi JOIN commerce.fulfillment ff ON ff.id=fi.fulfillment_id WHERE fi.item_id=oi.id AND ff.status='delivered')`,
      tx,
    );
    if (!missing.length) {
      await tx.execute(
        sql`UPDATE commerce."order" SET status='completed',version=version+1 WHERE id=${h.order_id}::uuid`,
      );
      await statusEvent(tx, h.order_id, "completed", a.id);
    }
    await emit(tx, h.merchant_id, "commerce.fulfillment." + p.status, id);
    return result;
  });
}
