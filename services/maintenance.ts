import { sql } from "drizzle-orm";
import { database } from "@/database";
import { rawRows } from "@/models/index"
import { rawRequireMerchantProfileById } from "@/models/merchant-profile"
import { rawRequireOrderById } from "@/models/order"
import { fail } from "@/lib/errors"
import { rawReleaseOrder } from "@/models/order";
export async function rawExpireReservations(merchantId: string | null = null) {
  const due = await rawRows(
    sql`SELECT id,merchant_id FROM commerce."order" WHERE status='awaiting_payment' AND payment_status='unpaid' AND expires_at<=now() AND (${merchantId}::uuid IS NULL OR merchant_id=${merchantId}::uuid) ORDER BY expires_at,id LIMIT 50`,
  );
  let expired = 0;
  for (const hint of due)
    await database.transaction(async (tx) => {
      await rawRequireMerchantProfileById(hint.merchant_id, tx, false);
      const o = await rawRequireOrderById(hint.id, tx);
      if (
        o.status === "awaiting_payment" &&
        o.payment_status === "unpaid" &&
        new Date(o.expires_at) <= new Date()
      ) {
        await rawReleaseOrder(o, "expired", tx, null);
        expired++;
      }
    });
  return { expired };
}
export async function rawClaimOutbox(
  consumer: string,
  merchantId: string | null = null,
  limit = 100,
) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) fail(400, "invalid_event_limit");
  return database.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${consumer}))`);
    const lease = crypto.randomUUID();
    const claims = await rawRows(
      sql`WITH picked AS(SELECT o.id FROM commerce.outbox o LEFT JOIN commerce.event_delivery d ON d.event_id=o.id AND d.consumer=${consumer} WHERE (${merchantId}::uuid IS NULL OR o.merchant_id=${merchantId}::uuid) AND (d.event_id IS NULL OR (d.acknowledged_at IS NULL AND d.lease_until<now())) ORDER BY o.created_at,o.id LIMIT ${limit}) INSERT INTO commerce.event_delivery(consumer,event_id,lease_id,lease_until) SELECT ${consumer},id,${lease}::uuid,now()+interval '60 seconds' FROM picked ON CONFLICT(consumer,event_id) DO UPDATE SET lease_id=EXCLUDED.lease_id,lease_until=EXCLUDED.lease_until,attempts=commerce.event_delivery.attempts+1 WHERE commerce.event_delivery.acknowledged_at IS NULL AND commerce.event_delivery.lease_until<now() RETURNING event_id,lease_id,attempts`,
      tx,
    );
    if (!claims.length) return [];
    return rawRows(
      sql`SELECT o.*,d.lease_id,d.lease_until,d.attempts FROM commerce.outbox o JOIN commerce.event_delivery d ON d.event_id=o.id AND d.consumer=${consumer} WHERE d.lease_id=${lease}::uuid ORDER BY o.created_at,o.id`,
      tx,
    );
  });
}
export async function rawAcknowledgeOutbox(
  consumer: string,
  id: string,
  leaseId: string,
) {
  const updated = await rawRows(
    sql`UPDATE commerce.event_delivery SET acknowledged_at=coalesce(acknowledged_at,now()) WHERE consumer=${consumer} AND event_id=${id}::uuid AND lease_id=${leaseId}::uuid AND (acknowledged_at IS NOT NULL OR lease_until>now()) RETURNING event_id`,
  );
  if (!updated.length) fail(409, "event_lease_lost");
  return { acknowledged: true };
}
