import { sql } from "drizzle-orm"
import { type Executor, database } from "@/database"
import { fail } from "@/lib/errors"
import { rawRows, rawCheckOrderRead, rawCheckMerchantPermission, rawFingerprint, rawCheckStorePermission, rawCheckMerchantRead, rawStorePermissionPredicate } from "@/models/index"
import { rawRequireMerchantProfileById } from "@/models/merchant-profile"
import { rawEnsureCustomerByActor } from "@/models/customer"
import { rawEmit } from "@/models/outbox"
import { rawStatusEvent } from "@/models/status-event"
import { rawCheckCart, rawQuoteInTransaction } from "@/models/cart"
import { type Actor } from "@/utils/interface"
import { type checkoutInput, type paymentInput, type pageInput, type returnInput, type returnDecisionInput, type refundInput } from "@/schemas/commerce"
import { type z } from "@gorth-com/structure/cores/zod"
import { roundRatio } from "@/utils/pricing"

export async function rawCheckout(a: Actor, p: z.infer<typeof checkoutInput>) {
  return database.transaction(async (tx) => {
    const [hint] = await rawRows(
      sql`SELECT merchant_id FROM commerce.cart WHERE id=${p.cartId}::uuid`,
      tx,
    );
    if (!hint) fail(404, "cart_not_found");
    await rawRequireMerchantProfileById(hint.merchant_id, tx);
    const c = await rawEnsureCustomerByActor(a, tx),
      hash = rawFingerprint(p);
    const [old] = await rawRows(
      sql`SELECT * FROM commerce."order" WHERE customer_id=${c.id}::uuid AND merchant_id=${hint.merchant_id}::uuid AND idempotency_key=${p.idempotencyKey}`,
      tx,
    );
    if (old) {
      if (old.fingerprint !== hash) fail(409, "idempotency_conflict");
      return old;
    }
    await rawCheckCart(a, p.cartId, tx, p.version);
    const q = await rawQuoteInTransaction(a, p, tx);
    if (q.totals.totalMinor !== p.expectedTotalMinor)
      fail(409, "price_changed");
    const [o] = await rawRows(
      sql`INSERT INTO commerce."order"(merchant_id,store_id,customer_id,cart_id,currency,subtotal_minor,discount_minor,tax_minor,shipping_minor,total_minor,address,pricing_snapshot,promotion_id,idempotency_key,fingerprint,expires_at) VALUES(${q.cart.merchant_id}::uuid,${q.cart.store_id}::uuid,${c.id}::uuid,${p.cartId}::uuid,${q.currency},${q.totals.subtotalMinor},${q.totals.discountMinor},${q.totals.taxMinor},${q.totals.shippingMinor},${q.totals.totalMinor},${JSON.stringify(q.address)}::jsonb,${JSON.stringify({ totals: q.totals, taxes: q.taxes, promotion: q.promotion })}::jsonb,${q.promotion?.id ?? null}::uuid,${p.idempotencyKey},${hash},now()+interval '15 minutes') RETURNING *`,
      tx,
    );
    if (p.note) {
      await tx.execute(
        sql`UPDATE commerce."order" SET note=${p.note} WHERE id=${o!.id}::uuid`,
      );
      o!.note = p.note;
    }
    for (const line of q.items) {
      const [item] = await rawRows(
        sql`INSERT INTO commerce.order_item(order_id,variant_id,sku,title,quantity,unit_minor,choices,stock_managed) VALUES(${o!.id}::uuid,${line.variant_id}::uuid,${line.sku},${line.title},${line.quantity},${line.unitMinor},${JSON.stringify(line.choices)}::jsonb,${line.stockManaged}) RETURNING id`,
        tx,
      );
      if (line.stockManaged) {
        let remaining = line.quantity;
        const stock = await rawRows(
          sql`SELECT b.* FROM commerce.balance b JOIN commerce.warehouse w ON w.id=b.warehouse_id WHERE b.variant_id=${line.variant_id}::uuid AND w.merchant_id=${q.cart.merchant_id}::uuid AND w.store_id=${q.cart.store_id}::uuid AND w.active AND b.on_hand>b.reserved ORDER BY b.warehouse_id FOR UPDATE OF b`,
          tx,
        );
        for (const balance of stock) {
          if (!remaining) break;
          const take = Math.min(remaining, balance.on_hand - balance.reserved);
          await tx.execute(
            sql`UPDATE commerce.balance SET reserved=reserved+${take} WHERE warehouse_id=${balance.warehouse_id}::uuid AND variant_id=${line.variant_id}::uuid`,
          );
          await tx.execute(
            sql`INSERT INTO commerce.reservation(order_id,item_id,warehouse_id,variant_id,quantity) VALUES(${o!.id}::uuid,${item!.id}::uuid,${balance.warehouse_id}::uuid,${line.variant_id}::uuid,${take})`,
          );
          remaining -= take;
        }
        if (remaining) fail(409, "insufficient_inventory");
      }
    }
    if (q.promotion)
      await tx.execute(
        sql`UPDATE commerce.promotion SET used=used+1 WHERE id=${q.promotion.id}::uuid`,
      );
    await tx.execute(
      sql`UPDATE commerce.cart SET status='converted',version=version+1 WHERE id=${p.cartId}::uuid`,
    );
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
    const [h] = await rawRows(
      sql`SELECT merchant_id FROM commerce."order" WHERE id=${id}::uuid`,
      tx,
    );
    if (!h) fail(404, "order_not_found");
    await rawRequireMerchantProfileById(h.merchant_id, tx, false);
    const o = await rawRequireOrderById(id, tx);
    await rawCheckOrderRead(a, o, tx);
    return {
      ...o,
      items: await rawRows(
        sql`SELECT * FROM commerce.order_item WHERE order_id=${id}::uuid ORDER BY id`,
        tx,
      ),
      history: await rawRows(
        sql`SELECT status,created_at FROM commerce.status_event WHERE order_id=${id}::uuid ORDER BY created_at,id`,
        tx,
      ),
      fulfillments: await rawRows(
        sql`SELECT * FROM commerce.fulfillment WHERE order_id=${id}::uuid ORDER BY created_at,id`,
        tx,
      ),
      returns: await rawRows(
        sql`SELECT * FROM commerce.return_request WHERE order_id=${id}::uuid ORDER BY created_at,id`,
        tx,
      ),
      payments: await rawRows(
        sql`SELECT external_id AS id,amount_minor,currency FROM commerce.payment_reference WHERE order_id=${id}::uuid ORDER BY external_id`,
        tx,
      ),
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
    const [r] = await rawRows(
      sql`SELECT r.*,o.merchant_id,o.store_id,o.currency,pr.external_id AS payment_id FROM commerce.return_request r JOIN commerce."order" o ON o.id=r.order_id JOIN commerce.payment_reference pr ON pr.order_id=o.id WHERE r.id=${returnId}::uuid AND pr.external_id=${paymentId}`,
      tx,
    );
    if (!r) fail(404, "return_not_found");
    await rawCheckStorePermission(a, r.merchant_id, r.store_id, ["finance"], tx);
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
    const [capture] = await rawRows(
      sql`SELECT * FROM commerce.payment_reference WHERE order_id=${id}::uuid AND external_id=${p.externalId}`,
      tx,
    );
    if (
      !capture ||
      o.currency !== p.currency ||
      p.amountMinor > Number(o.total_minor)
    )
      fail(422, "refund_mismatch");
    if (p.amountMinor <= Number(o.refunded_minor)) return { duplicate: true };
    await tx.execute(
      sql`UPDATE commerce."order" SET refunded_minor=${p.amountMinor},payment_status=${p.amountMinor === Number(o.total_minor) ? "refunded" : "partially_refunded"},version=version+1 WHERE id=${id}::uuid`,
    );
    // Physical goods are restocked only by the received-return workflow.
    await rawEmit(tx, o.merchant_id, "commerce.payment.refunded", id, {
      amountMinor: p.amountMinor,
      currency: p.currency,
    });
    return { refunded: true };
  });
}

export async function rawListOrder(a: Actor, p: z.infer<typeof pageInput>) {
  return rawRows(
    sql`SELECT o.id,o.merchant_id,o.currency,o.status,o.payment_status,o.total_minor,o.created_at,count(*) OVER()::int AS total FROM commerce."order" o JOIN commerce.customer c ON c.id=o.customer_id WHERE c.user_id=${a.id}::uuid ORDER BY o.created_at DESC,o.id LIMIT ${p.limit} OFFSET ${p.offset}`,
  );
}

export async function rawListMerchantOrder(
  a: Actor,
  m: string,
  p: z.infer<typeof pageInput>,
) {
  return database.transaction(async (tx) => {
    await rawCheckMerchantRead(a, m, tx);
    return rawRows(
      sql`SELECT o.*,count(*) OVER()::int AS total FROM commerce."order" o WHERE o.merchant_id=${m}::uuid AND ${rawStorePermissionPredicate(a, sql`o.merchant_id`, sql`o.store_id`, ["fulfillment", "finance", "support", "read"])} ORDER BY o.created_at DESC,o.id LIMIT ${p.limit} OFFSET ${p.offset}`,
      tx,
    );
  });
}

export async function rawReleaseOrder(
  o: Record<string, any>,
  status: "cancelled" | "expired",
  tx: Executor,
  actorId: string | null,
) {
  const reserved = await rawRows(
    sql`SELECT * FROM commerce.reservation WHERE order_id=${o.id}::uuid AND status='reserved' ORDER BY warehouse_id,variant_id FOR UPDATE`,
    tx,
  );
  for (const r of reserved)
    await tx.execute(
      sql`UPDATE commerce.balance SET reserved=reserved-${r.quantity} WHERE warehouse_id=${r.warehouse_id}::uuid AND variant_id=${r.variant_id}::uuid`,
    );
  await tx.execute(
    sql`UPDATE commerce.reservation SET status='released' WHERE order_id=${o.id}::uuid AND status='reserved'`,
  );
  if (o.promotion_id)
    await tx.execute(
      sql`UPDATE commerce.promotion SET used=greatest(used-1,0) WHERE id=${o.promotion_id}::uuid`,
    );
  await tx.execute(
    sql`UPDATE commerce."order" SET status=${status},version=version+1 WHERE id=${o.id}::uuid`,
  );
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
    const [h] = await rawRows(
      sql`SELECT merchant_id FROM commerce."order" WHERE id=${id}::uuid`,
      tx,
    );
    if (!h) fail(404, "order_not_found");
    await rawRequireMerchantProfileById(h.merchant_id, tx, false);
    const o = await rawRequireOrderById(id, tx);
    const c = await rawEnsureCustomerByActor(a, tx);
    if (c.id !== o.customer_id)
      await rawCheckStorePermission(a, o.merchant_id, o.store_id, ["support"], tx);
    if (o.version !== version) fail(409, "version_conflict");
    if (o.status !== "awaiting_payment" || o.payment_status !== "unpaid")
      fail(409, "order_not_cancellable");
    await rawReleaseOrder(o, "cancelled", tx, a.id);
    if (reason)
      await tx.execute(
        sql`UPDATE commerce."order" SET cancellation_reason=${reason} WHERE id=${id}::uuid`,
      );
    return { cancelled: true };
  });
}

export async function rawConfirmPayment(
  id: string,
  p: z.infer<typeof paymentInput>,
) {
  return database.transaction(async (tx) => {
    const [h] = await rawRows(
      sql`SELECT merchant_id FROM commerce."order" WHERE id=${id}::uuid`,
      tx,
    );
    if (!h) fail(404, "order_not_found");
    await rawRequireMerchantProfileById(h.merchant_id, tx, false);
    const o = await rawRequireOrderById(id, tx);
    const [previous] = await rawRows(
      sql`SELECT * FROM commerce.payment_reference WHERE external_id=${p.externalId} OR event_id=${p.eventId}`,
      tx,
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
      await tx.execute(
        sql`INSERT INTO commerce.payment_reference(order_id,external_id,event_id,amount_minor,currency) VALUES(${id}::uuid,${p.externalId},${p.eventId},${p.amountMinor},${p.currency})`,
      );
      await tx.execute(
        sql`UPDATE commerce."order" SET payment_status='refund_pending',version=version+1 WHERE id=${id}::uuid`,
      );
      await rawEmit(tx, o.merchant_id, "commerce.payment.refund_required", id, {
        externalId: p.externalId,
        amountMinor: p.amountMinor,
        currency: p.currency,
      });
      return { confirmed: false, refundRequired: true };
    }
    if (o.status !== "awaiting_payment") fail(409, "payment_cannot_confirm");
    const reservations = await rawRows(
      sql`SELECT * FROM commerce.reservation WHERE order_id=${id}::uuid AND status='reserved' ORDER BY warehouse_id,variant_id FOR UPDATE`,
      tx,
    );
    for (const r of reservations) {
      await tx.execute(
        sql`UPDATE commerce.balance SET on_hand=on_hand-${r.quantity},reserved=reserved-${r.quantity} WHERE warehouse_id=${r.warehouse_id}::uuid AND variant_id=${r.variant_id}::uuid`,
      );
      await tx.execute(
        sql`INSERT INTO commerce.movement(merchant_id,warehouse_id,variant_id,quantity,reason,command_key,fingerprint) VALUES(${o.merchant_id}::uuid,${r.warehouse_id}::uuid,${r.variant_id}::uuid,${-r.quantity},'order_paid',${"consume:" + r.id},${id})`,
      );
    }
    await tx.execute(
      sql`UPDATE commerce.reservation SET status='consumed' WHERE order_id=${id}::uuid AND status='reserved'`,
    );
    await tx.execute(
      sql`INSERT INTO commerce.payment_reference(order_id,external_id,event_id,amount_minor,currency) VALUES(${id}::uuid,${p.externalId},${p.eventId},${p.amountMinor},${p.currency})`,
    );
    await tx.execute(
      sql`UPDATE commerce."order" SET status='confirmed',payment_status='paid',version=version+1 WHERE id=${id}::uuid`,
    );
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
    const [h] = await rawRows(
      sql`SELECT merchant_id FROM commerce."order" WHERE id=${id}::uuid`,
      tx,
    );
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
    const [item] = await rawRows(
      sql`SELECT * FROM commerce.order_item WHERE id=${p.itemId}::uuid AND order_id=${id}::uuid`,
      tx,
    );
    if (!item) fail(404, "item_not_found");
    const [delivered] = await rawRows(
      sql`SELECT coalesce(sum(fi.quantity),0)::int AS quantity FROM commerce.fulfillment_item fi JOIN commerce.fulfillment f ON f.id=fi.fulfillment_id WHERE fi.item_id=${p.itemId}::uuid AND f.status='delivered'`,
      tx,
    );
    const [used] = await rawRows(
      sql`SELECT coalesce(sum(quantity),0)::int AS quantity FROM commerce.return_request WHERE item_id=${p.itemId}::uuid AND status<>'rejected'`,
      tx,
    );
    if (p.quantity + used!.quantity > delivered!.quantity)
      fail(409, "return_quantity_exceeded");
    const [r] = await rawRows(
      sql`INSERT INTO commerce.return_request(order_id,item_id,quantity,reason) VALUES(${id}::uuid,${p.itemId}::uuid,${p.quantity},${p.reason}) RETURNING *`,
      tx,
    );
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
    const [hint] = await rawRows(
      sql`SELECT r.*,o.merchant_id,o.store_id FROM commerce.return_request r JOIN commerce."order" o ON o.id=r.order_id WHERE r.id=${id}::uuid`,
      tx,
    );
    if (!hint) fail(404, "return_not_found");
    await rawCheckStorePermission(
      a,
      hint.merchant_id,
      hint.store_id,
      ["finance"],
      tx,
    );
    const o = await rawRequireOrderById(hint.order_id, tx);
    const [r] = await rawRows(
      sql`SELECT * FROM commerce.return_request WHERE id=${id}::uuid FOR UPDATE`,
      tx,
    );
    if (r!.version !== p.version) fail(409, "version_conflict");
    if (!(
      (r!.status === "requested" &&
        ["approved", "rejected"].includes(p.status)) ||
      (r!.status === "approved" && p.status === "received")
    ))
      fail(409, "invalid_return_transition");
    let amount: number | null = null;
    if (p.status === "received") {
      const [item] = await rawRows(
        sql`SELECT * FROM commerce.order_item WHERE id=${r!.item_id}::uuid`,
        tx,
      );
      if (item!.stock_managed) {
        const stock = await rawRows(
          sql`SELECT * FROM commerce.reservation WHERE item_id=${r!.item_id}::uuid AND status='consumed' ORDER BY warehouse_id,id`,
          tx,
        );
        let remaining = r!.quantity;
        const [prior] = await rawRows(
          sql`SELECT coalesce(sum(quantity),0)::int AS quantity FROM commerce.return_request WHERE item_id=${r!.item_id}::uuid AND id<>${id}::uuid AND status IN('received','refunded')`,
          tx,
        );
        let skip = prior!.quantity;
        for (const s of stock) {
          const offset = Math.min(skip, s.quantity);
          skip -= offset;
          const take = Math.min(remaining, s.quantity - offset);
          if (!take) continue;
          remaining -= take;
          await tx.execute(
            sql`UPDATE commerce.balance SET on_hand=on_hand+${take} WHERE warehouse_id=${s.warehouse_id}::uuid AND variant_id=${s.variant_id}::uuid`,
          );
          await tx.execute(
            sql`INSERT INTO commerce.movement(merchant_id,warehouse_id,variant_id,quantity,reason,command_key,fingerprint) VALUES(${o.merchant_id}::uuid,${s.warehouse_id}::uuid,${s.variant_id}::uuid,${take},'return_received',${"return:" + id + ":" + s.id},${id})`,
          );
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
    const [updated] = await rawRows(
      sql`UPDATE commerce.return_request SET status=${p.status},refund_amount_minor=${amount},version=version+1 WHERE id=${id}::uuid RETURNING *`,
      tx,
    );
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
    const [h] = await rawRows(
      sql`SELECT r.*,o.merchant_id FROM commerce.return_request r JOIN commerce."order" o ON o.id=r.order_id WHERE r.id=${id}::uuid`,
      tx,
    );
    if (!h) fail(404, "return_not_found");
    await rawRequireMerchantProfileById(h.merchant_id, tx, false);
    const o = await rawRequireOrderById(h.order_id, tx),
      [r] = await rawRows(
        sql`SELECT * FROM commerce.return_request WHERE id=${id}::uuid FOR UPDATE`,
        tx,
      );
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
    const [refunded] = await rawRows(
      sql`SELECT coalesce(sum(refund_amount_minor),0) AS amount FROM commerce.return_request WHERE order_id=${o.id}::uuid AND status='refunded'`,
      tx,
    );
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
        await rawRows(
          sql`SELECT id FROM commerce.return_request WHERE refund_reference=${p.externalId} UNION ALL SELECT id FROM commerce."order" WHERE refund_reference=${p.externalId}`,
          tx,
        )
      ).length
    )
      fail(409, "refund_reference_conflict");
    await tx.execute(
      sql`UPDATE commerce.return_request SET status='refunded',refund_reference=${p.externalId},version=version+1 WHERE id=${id}::uuid`,
    );
    await tx.execute(
      sql`UPDATE commerce."order" SET refunded_minor=greatest(refunded_minor,${Number(refunded!.amount) + p.amountMinor}),payment_status=${Math.max(Number(o.refunded_minor), Number(refunded!.amount) + p.amountMinor) === Number(o.total_minor) ? "refunded" : "partially_refunded"},version=version+1 WHERE id=${o.id}::uuid`,
    );
    await rawEmit(tx, o.merchant_id, "commerce.return.refunded", id);
    return { refunded: true };
  });
}

export async function rawConfirmOrderRefund(
  id: string,
  p: z.infer<typeof refundInput>,
) {
  return database.transaction(async (tx) => {
    const [hint] = await rawRows(
      sql`SELECT merchant_id FROM commerce."order" WHERE id=${id}::uuid`,
      tx,
    );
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
        await rawRows(
          sql`SELECT id FROM commerce.return_request WHERE refund_reference=${p.externalId} UNION ALL SELECT id FROM commerce."order" WHERE refund_reference=${p.externalId}`,
          tx,
        )
      ).length
    )
      fail(409, "refund_reference_conflict");
    await tx.execute(
      sql`UPDATE commerce."order" SET payment_status='refunded',refunded_minor=total_minor,refund_reference=${p.externalId},version=version+1 WHERE id=${id}::uuid`,
    );
    await rawEmit(tx, o.merchant_id, "commerce.order.refunded", id);
    return { refunded: true };
  });
}

export async function rawRequireOrderById(id: string, tx: Executor) {
  const [o] = await rawRows(
    sql`SELECT * FROM commerce."order" WHERE id=${id}::uuid FOR UPDATE`,
    tx,
  );
  if (!o) fail(404, "order_not_found");
  return o;
}
