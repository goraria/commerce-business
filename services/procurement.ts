import { sql } from "drizzle-orm";
import { rawRows } from "@/database"
import { rawMerchantCommand, rawFingerprint, rawMerchantQuery, rawCatalogQuery, rawCheckWarehousePermission, rawStorePermissionPredicate } from "@/models/index"
import { rawRequireMerchantProfileById } from "@/models/merchant-profile"
import { rawRequireVariantByIdAndMerchantId } from "@/models/variant"
import { fail } from "@/lib/errors"
import { rawEmit } from "@/models/outbox"
import type { Actor } from "@/utils/interface";
import type { z } from "@gorth-com/structure/cores/zod";
import type { scopedPageInput } from "@/schemas/commerce";
import type {
  supplierInput,
  supplierEdit,
  purchaseInput,
  purchaseState,
  transferInput,
} from "@/schemas/procurement";
export async function listProcurement(
  a: Actor,
  m: string,
  resource: "supplier" | "purchase",
  p: z.infer<typeof scopedPageInput>,
) {
  return rawCatalogQuery(a, m, ["inventory", "finance", "read"], async (tx) => {
    const table = sql`${sql.identifier("commerce")}.${sql.identifier(resource)}`,
      where = sql`merchant_id=${m}::uuid ${resource === "supplier" ? sql`AND name ILIKE ${"%" + p.q + "%"}` : sql`AND (status ILIKE ${"%" + p.q + "%"} OR id::text ILIKE ${"%" + p.q + "%"}) AND EXISTS(SELECT 1 FROM commerce.warehouse pw WHERE pw.id=commerce.purchase.warehouse_id ${p.storeId ? sql`AND pw.store_id=${p.storeId}::uuid` : sql``} AND ${rawStorePermissionPredicate(a, sql`pw.merchant_id`, sql`pw.store_id`, ["inventory", "finance", "read"])})`}`;
    const data = await rawRows(
      sql`SELECT ${resource === "supplier" ? sql`id,name,contact,email,phone,address,active,version` : sql`id,supplier_id,warehouse_id,status,currency,total_minor,note,created_at,version`} FROM ${table} WHERE ${where} ORDER BY id LIMIT ${p.limit} OFFSET ${p.offset}`,
      tx,
    );
    const [n] = await rawRows<{ total: number }>(
      sql`SELECT count(*)::int total FROM ${table} WHERE ${where}`,
      tx,
    );
    return { data, total: n!.total, limit: p.limit, offset: p.offset };
  });
}
export async function getProcurement(
  a: Actor,
  m: string,
  resource: "supplier" | "purchase",
  id: string,
) {
  return rawCatalogQuery(a, m, ["inventory", "finance", "read"], async (tx) => {
    const [record] = await rawRows(
      sql`SELECT * FROM ${sql.identifier("commerce")}.${sql.identifier(resource)} WHERE id=${id}::uuid AND merchant_id=${m}::uuid`,
      tx,
    );
    if (!record) fail(404, "not_found");
    if (resource === "purchase")
      await rawCheckWarehousePermission(
        a,
        m,
        String(record.warehouse_id),
        ["inventory", "finance", "read"],
        tx,
      );
    const { fingerprint: _fingerprint, command_key: _key, ...result } = record;
    if (resource === "purchase")
      result.items = await rawRows(
        sql`SELECT variant_id,quantity,unit_cost_minor FROM commerce.purchase_item WHERE purchase_id=${id}::uuid ORDER BY id`,
        tx,
      );
    return result;
  });
}
export async function createSupplier(
  a: Actor,
  m: string,
  p: z.infer<typeof supplierInput>,
) {
  return rawMerchantCommand(
    a,
    m,
    ["inventory", "finance"],
    async (tx) =>
      (
        await rawRows(
          sql`INSERT INTO commerce.supplier(merchant_id,name,contact,email,phone,address,active) VALUES(${m}::uuid,${p.name},${p.contact},${p.email},${p.phone},${p.address},${p.active}) RETURNING *`,
          tx,
        )
      )[0],
  );
}
export async function editSupplier(
  a: Actor,
  m: string,
  id: string,
  p: z.infer<typeof supplierEdit>,
) {
  return rawMerchantCommand(a, m, ["inventory", "finance"], async (tx) => {
    const [r] = await rawRows(
      sql`UPDATE commerce.supplier SET name=${p.name},contact=${p.contact},email=${p.email},phone=${p.phone},address=${p.address},active=${p.active},version=version+1 WHERE id=${id}::uuid AND merchant_id=${m}::uuid AND version=${p.version} RETURNING *`,
      tx,
    );
    if (!r) fail(409, "version_conflict");
    return r;
  });
}
export async function createPurchase(
  a: Actor,
  m: string,
  p: z.infer<typeof purchaseInput>,
) {
  return rawMerchantQuery(a, m, async (tx) => {
    await rawCheckWarehousePermission(
      a,
      m,
      p.warehouseId,
      ["inventory", "finance"],
      tx,
    );
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${m + ":purchase:" + p.idempotencyKey}))`,
    );
    const hash = rawFingerprint(p),
      [old] = await rawRows(
        sql`SELECT id,fingerprint FROM commerce.purchase WHERE merchant_id=${m}::uuid AND command_key=${p.idempotencyKey}`,
        tx,
      );
    if (old) {
      if (old.fingerprint !== hash) fail(409, "idempotency_conflict");
      return { id: old.id };
    }
    const merchant = await rawRequireMerchantProfileById(m, tx);
    const [s] = await rawRows(
      sql`SELECT id FROM commerce.supplier WHERE id=${p.supplierId}::uuid AND merchant_id=${m}::uuid AND active`,
      tx,
    );
    const [w] = await rawRows(
      sql`SELECT id FROM commerce.warehouse WHERE id=${p.warehouseId}::uuid AND merchant_id=${m}::uuid AND active`,
      tx,
    );
    if (!s || !w) fail(404, "supplier_or_warehouse_not_found");
    for (const i of p.items) {
      const v = await rawRequireVariantByIdAndMerchantId(i.variantId, m, tx);
      if (!v.stock_managed) fail(422, "untracked_variant");
    }
    const total = p.items.reduce((n, i) => n + i.quantity * i.unitCostMinor, 0);
    const [order] = await rawRows(
      sql`INSERT INTO commerce.purchase(merchant_id,supplier_id,warehouse_id,currency,total_minor,note,command_key,fingerprint) VALUES(${m}::uuid,${p.supplierId}::uuid,${p.warehouseId}::uuid,${merchant.currency},${total},${p.note},${p.idempotencyKey},${hash}) RETURNING id,status,version,total_minor,currency`,
      tx,
    );
    for (const i of p.items)
      await tx.execute(
        sql`INSERT INTO commerce.purchase_item(purchase_id,variant_id,quantity,unit_cost_minor) VALUES(${order!.id}::uuid,${i.variantId}::uuid,${i.quantity},${i.unitCostMinor})`,
      );
    await rawEmit(tx, m, "commerce.purchase.created", String(order!.id));
    return order;
  });
}
export async function transitionPurchase(
  a: Actor,
  m: string,
  id: string,
  p: z.infer<typeof purchaseState>,
) {
  return rawMerchantQuery(a, m, async (tx) => {
    const [o] = await rawRows(
      sql`SELECT * FROM commerce.purchase WHERE id=${id}::uuid AND merchant_id=${m}::uuid FOR UPDATE`,
      tx,
    );
    if (!o) fail(404, "not_found");
    await rawCheckWarehousePermission(
      a,
      m,
      String(o.warehouse_id),
      ["inventory", "finance"],
      tx,
    );
    if (o.status === p.status && o.version === p.version + 1)
      return { id: o.id, status: o.status, version: o.version };
    if (o.version !== p.version) fail(409, "version_conflict");
    if (
      !(
        {
          draft: ["sent", "cancelled"],
          sent: ["received", "cancelled"],
        } as Record<string, string[]>
      )[o.status]?.includes(p.status)
    )
      fail(409, "invalid_purchase_transition");
    if (p.status === "received") {
      const [w] = await rawRows(
        sql`SELECT id FROM commerce.warehouse WHERE id=${o.warehouse_id}::uuid AND merchant_id=${m}::uuid AND active`,
        tx,
      );
      if (!w) fail(409, "warehouse_inactive");
      const items = await rawRows(
        sql`SELECT * FROM commerce.purchase_item WHERE purchase_id=${id}::uuid ORDER BY variant_id`,
        tx,
      );
      for (const i of items) {
        await tx.execute(
          sql`INSERT INTO commerce.balance(warehouse_id,variant_id) VALUES(${o.warehouse_id}::uuid,${i.variant_id}::uuid) ON CONFLICT DO NOTHING`,
        );
        const changed = await rawRows(
          sql`UPDATE commerce.balance SET on_hand=on_hand+${i.quantity} WHERE warehouse_id=${o.warehouse_id}::uuid AND variant_id=${i.variant_id}::uuid AND on_hand+${i.quantity}<=10000000 RETURNING variant_id`,
          tx,
        );
        if (!changed.length) fail(409, "stock_limit");
        await tx.execute(
          sql`INSERT INTO commerce.movement(merchant_id,warehouse_id,variant_id,quantity,reason,command_key,fingerprint) VALUES(${m}::uuid,${o.warehouse_id}::uuid,${i.variant_id}::uuid,${i.quantity},'Purchase receipt',${"purchase:" + id + ":" + i.variant_id},${rawFingerprint({ purchase: id, variant: i.variant_id, quantity: i.quantity })})`,
        );
      }
    }
    const [next] = await rawRows(
      sql`UPDATE commerce.purchase SET status=${p.status},version=version+1 WHERE id=${id}::uuid RETURNING id,status,version,total_minor,currency`,
      tx,
    );
    await rawEmit(tx, m, "commerce.purchase." + p.status, id);
    return next;
  });
}
export async function transferStock(
  a: Actor,
  m: string,
  p: z.infer<typeof transferInput>,
) {
  return rawMerchantQuery(a, m, async (tx) => {
    await rawCheckWarehousePermission(a, m, p.fromWarehouseId, ["inventory"], tx);
    await rawCheckWarehousePermission(a, m, p.toWarehouseId, ["inventory"], tx);
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${m + ":stock-transfer"}))`,
    );
    const hash = rawFingerprint(p),
      key = "transfer:" + p.idempotencyKey;
    const [old] = await rawRows(
      sql`SELECT * FROM commerce.movement WHERE merchant_id=${m}::uuid AND command_key=${key + ":out"}`,
      tx,
    );
    if (old) {
      if (old.fingerprint !== hash) fail(409, "idempotency_conflict");
      return { transferred: true };
    }
    const warehouses = await rawRows(
      sql`SELECT id FROM commerce.warehouse WHERE id IN(${p.fromWarehouseId}::uuid,${p.toWarehouseId}::uuid) AND merchant_id=${m}::uuid AND active ORDER BY id FOR UPDATE`,
      tx,
    );
    if (warehouses.length !== 2) fail(404, "warehouse_not_found");
    const v = await rawRequireVariantByIdAndMerchantId(p.variantId, m, tx);
    if (!v.stock_managed) fail(422, "untracked_variant");
    await tx.execute(
      sql`INSERT INTO commerce.balance(warehouse_id,variant_id) VALUES(${p.fromWarehouseId}::uuid,${p.variantId}::uuid),(${p.toWarehouseId}::uuid,${p.variantId}::uuid) ON CONFLICT DO NOTHING`,
    );
    const changed = await rawRows(
      sql`UPDATE commerce.balance SET on_hand=on_hand-${p.quantity} WHERE warehouse_id=${p.fromWarehouseId}::uuid AND variant_id=${p.variantId}::uuid AND on_hand-reserved>=${p.quantity} RETURNING *`,
      tx,
    );
    if (!changed.length) fail(409, "insufficient_available_stock");
    const added = await rawRows(
      sql`UPDATE commerce.balance SET on_hand=on_hand+${p.quantity} WHERE warehouse_id=${p.toWarehouseId}::uuid AND variant_id=${p.variantId}::uuid AND on_hand+${p.quantity}<=10000000 RETURNING *`,
      tx,
    );
    if (!added.length) fail(409, "stock_limit");
    for (const [warehouse, quantity, suffix] of [
      [p.fromWarehouseId, -p.quantity, "out"],
      [p.toWarehouseId, p.quantity, "in"],
    ] as const)
      await tx.execute(
        sql`INSERT INTO commerce.movement(merchant_id,warehouse_id,variant_id,quantity,reason,command_key,fingerprint) VALUES(${m}::uuid,${warehouse}::uuid,${p.variantId}::uuid,${quantity},${p.reason},${key + ":" + suffix},${hash})`,
      );
    await rawEmit(tx, m, "commerce.inventory.transferred", p.variantId);
    return { transferred: true };
  });
}
