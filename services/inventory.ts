import { sql } from "drizzle-orm";
import { rawRows } from "@/database"
import { rawMerchantCommand, rawFingerprint, rawMerchantQuery, rawCheckStorePermission, rawCheckWarehousePermission, rawStorePermissionPredicate } from "@/models/index"
import { fail } from "@/lib/errors"
import { rawRequireActiveStoreProfileByIdAndMerchantId } from "@/models/store-profile"
import { rawRequireVariantByIdAndMerchantId } from "@/models/variant"
import { rawEmit } from "@/models/outbox"
import type { Actor } from "@/utils/interface";
import type {
  warehouseInput,
  stockInput,
  scopedPageInput,
} from "@/schemas/commerce";
import type { z } from "@gorth-com/structure/cores/zod";
export async function createWarehouse(
  a: Actor,
  m: string,
  p: z.infer<typeof warehouseInput>,
) {
  return rawMerchantQuery(a, m, async (tx) => {
    await rawCheckStorePermission(a, m, p.storeId, ["inventory"], tx);
    await rawRequireActiveStoreProfileByIdAndMerchantId(p.storeId, m, tx);
    return (
      await rawRows(
        sql`INSERT INTO commerce.warehouse(merchant_id,store_id,name) VALUES(${m}::uuid,${p.storeId}::uuid,${p.name}) RETURNING *`,
        tx,
      )
    )[0];
  });
}
export async function adjustStock(
  a: Actor,
  m: string,
  p: z.infer<typeof stockInput>,
) {
  return rawMerchantQuery(a, m, async (tx) => {
    const scopedWarehouse = await rawCheckWarehousePermission(
      a,
      m,
      p.warehouseId,
      ["inventory"],
      tx,
    );
    if (!scopedWarehouse.active) fail(404, "warehouse_not_found");
    const hash = rawFingerprint(p),
      [previous] = await rawRows(
        sql`SELECT * FROM commerce.movement WHERE merchant_id=${m}::uuid AND command_key=${p.idempotencyKey}`,
        tx,
      );
    if (previous) {
      if (previous.fingerprint !== hash) fail(409, "idempotency_conflict");
      return previous;
    }
    const [w] = await rawRows(
      sql`SELECT * FROM commerce.warehouse WHERE id=${p.warehouseId}::uuid AND merchant_id=${m}::uuid AND active`,
      tx,
    );
    if (!w) fail(404, "warehouse_not_found");
    const v = await rawRequireVariantByIdAndMerchantId(p.variantId, m, tx);
    if (!v.stock_managed) fail(422, "untracked_variant");
    await tx.execute(
      sql`INSERT INTO commerce.balance(warehouse_id,variant_id) VALUES(${p.warehouseId}::uuid,${p.variantId}::uuid) ON CONFLICT DO NOTHING`,
    );
    const updated = await rawRows(
      sql`UPDATE commerce.balance SET on_hand=on_hand+${p.quantity} WHERE warehouse_id=${p.warehouseId}::uuid AND variant_id=${p.variantId}::uuid AND on_hand+${p.quantity}>=reserved AND on_hand+${p.quantity}<=10000000 RETURNING *`,
      tx,
    );
    if (!updated.length) fail(409, "insufficient_available_stock");
    const [movement] = await rawRows(
      sql`INSERT INTO commerce.movement(merchant_id,warehouse_id,variant_id,quantity,reason,command_key,fingerprint) VALUES(${m}::uuid,${p.warehouseId}::uuid,${p.variantId}::uuid,${p.quantity},${p.reason},${p.idempotencyKey},${hash}) RETURNING *`,
      tx,
    );
    await rawEmit(tx, m, "commerce.inventory.changed", p.variantId);
    return movement;
  });
}
export async function listInventory(
  a: Actor,
  m: string,
  p: z.infer<typeof scopedPageInput>,
) {
  return rawMerchantQuery(a, m, (tx) =>
    rawRows(
      sql`SELECT w.id AS warehouse_id,w.name,b.variant_id,b.on_hand,b.reserved,b.on_hand-b.reserved AS available,v.sku,count(*) OVER()::int AS total FROM commerce.warehouse w JOIN commerce.balance b ON b.warehouse_id=w.id JOIN commerce.variant v ON v.id=b.variant_id WHERE w.merchant_id=${m}::uuid ${p.storeId ? sql`AND w.store_id=${p.storeId}::uuid` : sql``} AND ${rawStorePermissionPredicate(a, sql`w.merchant_id`, sql`w.store_id`, ["inventory", "read"])} AND (v.sku ILIKE ${"%" + p.q + "%"} OR w.name ILIKE ${"%" + p.q + "%"}) ORDER BY w.id,v.id LIMIT ${p.limit} OFFSET ${p.offset}`,
      tx,
    ),
  );
}
export async function listMovement(
  a: Actor,
  m: string,
  p: z.infer<typeof scopedPageInput>,
) {
  return rawMerchantQuery(a, m, (tx) =>
    rawRows(
      sql`SELECT mv.*,count(*) OVER()::int AS total FROM commerce.movement mv JOIN commerce.warehouse w ON w.id=mv.warehouse_id WHERE mv.merchant_id=${m}::uuid ${p.storeId ? sql`AND w.store_id=${p.storeId}::uuid` : sql``} AND ${rawStorePermissionPredicate(a, sql`w.merchant_id`, sql`w.store_id`, ["inventory", "read"])} AND (mv.reason ILIKE ${"%" + p.q + "%"} OR w.name ILIKE ${"%" + p.q + "%"}) ORDER BY mv.created_at DESC,mv.id LIMIT ${p.limit} OFFSET ${p.offset}`,
      tx,
    ),
  );
}
export async function listWarehouse(
  a: Actor,
  m: string,
  p: z.infer<typeof scopedPageInput>,
) {
  return rawMerchantQuery(a, m, (tx) =>
    rawRows(
      sql`SELECT w.* FROM commerce.warehouse w WHERE w.merchant_id=${m}::uuid ${p.storeId ? sql`AND w.store_id=${p.storeId}::uuid` : sql``} AND ${rawStorePermissionPredicate(a, sql`w.merchant_id`, sql`w.store_id`, ["inventory", "read"])} AND w.name ILIKE ${"%" + p.q + "%"} ORDER BY w.id LIMIT ${p.limit} OFFSET ${p.offset}`,
      tx,
    ),
  );
}
