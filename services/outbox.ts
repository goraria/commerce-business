import { sql } from "drizzle-orm";
import { database } from "@/database";
import { rawRows } from "@/database"
import { fail } from "@/lib/errors"
import { rawClaimOutbox } from "@/services/maintenance";
import { getStaffRecipients, deliverOutbox } from "@/services/outbox-transport";
import { discoveryProduct, eventCapability } from "@/utils/outbox";
import { businessKinds } from "@/utils/constant";
import type { OutboxEvent, OutboxDelivery } from "@/schemas/outbox";

async function orderForEvent(event: OutboxEvent) {
  if (/^commerce\.(order|payment)\./.test(event.type))
    return rawRows(sql`SELECT o.customer_id,o.store_id FROM commerce."order" o WHERE o.id=${event.resource_id}::uuid AND o.merchant_id=${event.merchant_id}::uuid`);
  if (/^commerce\.(return|fulfillment)\./.test(event.type)) {
    const table = event.type.startsWith("commerce.return.") ? "return_request" : "fulfillment";
    return rawRows(sql`SELECT o.customer_id,o.store_id FROM commerce.${sql.identifier(table)} r JOIN commerce."order" o ON o.id=r.order_id WHERE r.id=${event.resource_id}::uuid AND o.merchant_id=${event.merchant_id}::uuid`);
  }
  if (event.type.startsWith("commerce.loyalty."))
    return rawRows(sql`SELECT customer_id,NULL::uuid AS store_id FROM commerce.loyalty_reward WHERE id=${event.resource_id}::uuid AND merchant_id=${event.merchant_id}::uuid`);
  if (event.type.startsWith("commerce.purchase."))
    return rawRows(sql`SELECT NULL::uuid AS customer_id,w.store_id FROM commerce.purchase p JOIN commerce.warehouse w ON w.id=p.warehouse_id WHERE p.id=${event.resource_id}::uuid AND p.merchant_id=${event.merchant_id}::uuid`);
  if (event.type === "commerce.store.changed")
    return rawRows(sql`SELECT NULL::uuid AS customer_id,id AS store_id FROM commerce.store_profile WHERE id=${event.resource_id}::uuid AND merchant_id=${event.merchant_id}::uuid`);
  if (event.type === "commerce.warehouse.changed")
    return rawRows(sql`SELECT NULL::uuid AS customer_id,store_id FROM commerce.warehouse WHERE id=${event.resource_id}::uuid AND merchant_id=${event.merchant_id}::uuid`);
  return [];
}

async function stageEvent(target: "notify" | "discovery", event: OutboxEvent) {
  const [merchant] = await rawRows(sql`SELECT business_kind,sso_organization_id,status FROM commerce.merchant_profile WHERE id=${event.merchant_id}::uuid`);
  const businessKind = businessKinds.find((kind) => kind === merchant?.business_kind);
  if (!merchant || !businessKind) fail(503, "outbox_merchant_unavailable");
  const application = businessKind === "retail" ? "marketplace" : businessKind;
  const deliveries: Array<{ key: string; payload: Record<string, unknown> }> = [];
  if (target === "discovery" && event.type === "commerce.product.changed") {
    const [product] = await rawRows(sql`SELECT p.id,p.title,p.description,p.status,p.version,p.merchant_id,p.kind,m.status AS merchant_status FROM commerce.product p JOIN commerce.merchant_profile m ON m.id=p.merchant_id WHERE p.id=${event.resource_id}::uuid AND p.merchant_id=${event.merchant_id}::uuid`);
    if (!product) fail(503, "outbox_product_unavailable");
    deliveries.push({ key: product.id, payload: discoveryProduct(event.id, product as Parameters<typeof discoveryProduct>[1]) });
  }
  if (target === "notify") {
    if (!merchant.sso_organization_id) fail(503, "outbox_merchant_identity_required");
    const [order] = await orderForEvent(event);
    if (/^commerce\.(order|payment|return|fulfillment|loyalty|purchase)\./.test(event.type) && !order)
      fail(503, "outbox_record_unavailable");
    const [store] = order?.store_id
      ? await rawRows(sql`SELECT sso_team_id FROM commerce.store_profile WHERE id=${order.store_id}::uuid AND merchant_id=${event.merchant_id}::uuid`)
      : [];
    if (order?.store_id && !store?.sso_team_id) fail(503, "outbox_store_identity_required");
    const recipients = await getStaffRecipients(application, merchant.sso_organization_id, store?.sso_team_id ?? null, eventCapability(event.type));
    const subjects = new Map(recipients.map(recipient => [recipient.subject, recipient]));
    if (order?.customer_id) {
      const [customer] = await rawRows(sql`SELECT u.external_user_id AS subject,u.name,u.email FROM commerce.customer c JOIN commerce."user" u ON u.id=c.user_id WHERE c.id=${order.customer_id}::uuid AND u.status='active'`);
      if (customer) subjects.set(customer.subject, customer as { subject: string; name: string; email: string });
    }
    for (const recipient of subjects.values()) deliveries.push({ key: recipient.subject, payload: {
      recipientExternalUserId: recipient.subject,
      recipientProfile: { name: recipient.name.slice(0, 255), email: recipient.email },
      type: event.type, title: "Commerce update", body: "A commerce record has been updated.",
      resourceType: event.type.split(".")[1], resourceId: event.resource_id,
      payload: { eventId: event.id, merchantId: event.merchant_id },
      deduplicationKey: "commerce:" + event.id + ":" + recipient.subject,
      // In-app only. External delivery needs verified endpoints and a separately configured channel policy.
      channels: [],
    } });
  }
  await database.transaction(async tx => {
    const owned = await rawRows(sql`SELECT event_id FROM commerce.event_delivery WHERE consumer=${"integration:" + target} AND event_id=${event.id}::uuid AND lease_id=${event.lease_id}::uuid AND acknowledged_at IS NULL AND lease_until>now() FOR UPDATE`, tx);
    if (!owned.length) fail(409, "event_lease_lost");
    if (deliveries.length) await tx.execute(sql`
      INSERT INTO commerce.outbox_delivery(event_id,target,application,destination_key,payload)
      VALUES ${sql.join(deliveries.map(delivery => sql`(${event.id}::uuid,${target},${application},${delivery.key},${JSON.stringify(delivery.payload)}::jsonb)`), sql`, `)}
      ON CONFLICT(event_id,target,destination_key) DO NOTHING`);
    await tx.execute(sql`UPDATE commerce.event_delivery SET acknowledged_at=now() WHERE consumer=${"integration:" + target} AND event_id=${event.id}::uuid AND lease_id=${event.lease_id}::uuid`);
  });
}

export async function rawDispatchOutbox(merchantId: string | null = null) {
  let staged = 0, delivered = 0, failed = 0;
  // Stage one event per consumer to keep the existing 60-second claim bounded.
  for (const target of ["notify", "discovery"] as const) {
    const events = await rawClaimOutbox("integration:" + target, merchantId, 1);
    for (const event of events) {
      try { await stageEvent(target, event as OutboxEvent); staged++; }
      catch {
        // Defer a poison/unconfigured source event so the next bounded batch can
        // make progress on other merchants instead of repeatedly picking it first.
        await database.execute(sql`UPDATE commerce.event_delivery SET lease_until=now()+least(3600,60*power(2,least(attempts,6)))*interval '1 second' WHERE consumer=${"integration:" + target} AND event_id=${event.id}::uuid AND lease_id=${event.lease_id}::uuid AND acknowledged_at IS NULL`);
        failed++;
      }
    }
  }
  const lease = crypto.randomUUID();
  const pending = await rawRows<OutboxDelivery>(sql`
    WITH picked AS (
      SELECT d.id FROM commerce.outbox_delivery d JOIN commerce.outbox o ON o.id=d.event_id
      WHERE d.delivered_at IS NULL AND d.available_at<=now() AND (d.lease_until IS NULL OR d.lease_until<=now())
        AND (${merchantId}::uuid IS NULL OR o.merchant_id=${merchantId}::uuid)
      ORDER BY d.available_at,d.id LIMIT 20 FOR UPDATE OF d SKIP LOCKED
    ) UPDATE commerce.outbox_delivery d SET lease_token=${lease}::uuid,lease_until=now()+interval '180 seconds',attempts=d.attempts+1
      FROM picked WHERE d.id=picked.id RETURNING d.id,d.target,d.application,d.payload`);
  for (let offset = 0; offset < pending.length; offset += 4) {
    await Promise.all(pending.slice(offset, offset + 4).map(async delivery => {
      try {
        await deliverOutbox(delivery);
        const ack = await rawRows(sql`UPDATE commerce.outbox_delivery SET delivered_at=now(),lease_until=NULL WHERE id=${delivery.id}::uuid AND lease_token=${lease}::uuid AND delivered_at IS NULL RETURNING id`);
        delivered += ack.length;
      } catch {
        await database.execute(sql`UPDATE commerce.outbox_delivery SET lease_until=NULL,available_at=now()+least(3600,power(2,least(attempts,12)))*interval '1 second' WHERE id=${delivery.id}::uuid AND lease_token=${lease}::uuid AND delivered_at IS NULL`);
        failed++;
      }
    }));
  }
  return { staged, delivered, failed, more: staged > 0 || pending.length === 20 };
}
