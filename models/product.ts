import { sql } from "drizzle-orm"
import { database } from "@/database"
import { rawRequireMerchantProfileById } from "@/models/merchant-profile"
import { rawRows, rawMerchantCommand, rawCatalogQuery, rawCheckMerchantPermission, rawFingerprint } from "@/models/index"
import { fail } from "@/lib/errors"
import { rawEmit } from "@/models/outbox"
import { rawRequireActiveStoreProfileByIdAndMerchantId } from "@/models/store-profile"
import { type Actor } from "@/utils/interface"
import { type productInput, type productEditInput, type pageInput } from "@/schemas/commerce"
import { type z } from "@gorth-com/structure/cores/zod"
import { type productDraftInput } from "@/schemas/product-draft"
import { rawVerifyProductImages } from "@/services/product-media"

export async function rawCreateProduct(
  a: Actor,
  m: string,
  p: z.infer<typeof productInput>,
) {
  if (p.mediaAssetIds.length) fail(422, "create_product_then_attach_media");
  return rawMerchantCommand(a, m, ["catalog"], async (tx) => {
    if (
      p.categoryId &&
      !(
        await rawRows(
          sql`SELECT id FROM commerce.category WHERE id=${p.categoryId}::uuid AND merchant_id=${m}::uuid AND active`,
          tx,
        )
      ).length
    )
      fail(404, "category_not_found");
    const [v] = await rawRows(
      sql`INSERT INTO commerce.product(merchant_id,category_id,title,description,kind,media_asset_ids,option_groups) VALUES(${m}::uuid,${p.categoryId}::uuid,${p.title},${p.description},${p.kind},${JSON.stringify(p.mediaAssetIds)}::jsonb,${JSON.stringify(p.optionGroups)}::jsonb) RETURNING *`,
      tx,
    );
    return v;
  });
}

export async function rawEditProduct(
  a: Actor,
  m: string,
  id: string,
  p: z.infer<typeof productEditInput>,
  token = "",
) {
  return rawMerchantCommand(a, m, ["catalog"], async (tx) => {
    const [old] = await rawRows(
      sql`SELECT * FROM commerce.product WHERE id=${id}::uuid AND merchant_id=${m}::uuid FOR UPDATE`,
      tx,
    );
    if (!old) fail(404, "product_not_found");
    if (old.version !== p.version) fail(409, "version_conflict");
    if (
      p.mediaAssetIds &&
      JSON.stringify(p.mediaAssetIds) !== JSON.stringify(old.media_asset_ids)
    )
      await rawVerifyProductImages(
        a,
        {
          id,
          mediaAssetIds: p.mediaAssetIds.filter(
            (assetId) => !old.media_asset_ids.includes(assetId),
          ),
        },
        token,
      );
    if (
      p.categoryId &&
      !(
        await rawRows(
          sql`SELECT id FROM commerce.category WHERE id=${p.categoryId}::uuid AND merchant_id=${m}::uuid AND active`,
          tx,
        )
      ).length
    )
      fail(404, "category_not_found");
    if (
      p.kind &&
      p.kind !== old.kind &&
      (
        await rawRows(
          sql`SELECT id FROM commerce.variant WHERE product_id=${id}::uuid`,
          tx,
        )
      ).length
    )
      fail(409, "product_kind_immutable_with_variants");
    if (
      p.status === "active" &&
      !(
        await rawRows(
          sql`SELECT id FROM commerce.variant WHERE product_id=${id}::uuid AND active`,
          tx,
        )
      ).length
    )
      fail(409, "active_variant_required");
    const merged = {
      ...old,
      ...Object.fromEntries(
        Object.entries(p).filter(([, v]) => v !== undefined),
      ),
    };
    const [v] = await rawRows(
      sql`UPDATE commerce.product SET title=${merged.title},description=${merged.description},kind=${merged.kind},category_id=${p.categoryId === undefined ? old.category_id : p.categoryId}::uuid,media_asset_ids=${JSON.stringify(p.mediaAssetIds ?? old.media_asset_ids)}::jsonb,option_groups=${JSON.stringify(p.optionGroups ?? old.option_groups)}::jsonb,status=${p.status ?? old.status},version=version+1 WHERE id=${id}::uuid RETURNING *`,
      tx,
    );
    await rawEmit(tx, m, "commerce.product.changed", id);
    return v;
  });
}

export async function rawListProduct(
  a: Actor,
  m: string,
  p: z.infer<typeof pageInput>,
) {
  return database.transaction(async (tx) => {
    await rawRequireMerchantProfileById(m, tx);
    return rawRows(
      sql`SELECT p.id,p.title,p.description,p.kind,p.media_asset_ids,(SELECT min(v.price_minor) FROM commerce.variant v WHERE v.product_id=p.id AND v.active) AS price_minor,count(*) OVER()::int AS total FROM commerce.product p WHERE p.merchant_id=${m}::uuid AND p.status='active' AND p.title ILIKE ${"%" + p.q + "%"} ORDER BY p.created_at DESC,p.id LIMIT ${p.limit} OFFSET ${p.offset}`,
      tx,
    );
  });
}

export async function rawGetProduct(a: Actor, m: string, id: string) {
  return database.transaction(async (tx) => {
    await rawRequireMerchantProfileById(m, tx);
    const [p] = await rawRows(
      sql`SELECT * FROM commerce.product WHERE id=${id}::uuid AND merchant_id=${m}::uuid AND status='active'`,
      tx,
    );
    if (!p) fail(404, "product_not_found");
    return {
      ...p,
      variants: await rawRows(
        sql`SELECT id,sku,title,price_minor,attributes FROM commerce.variant WHERE product_id=${id}::uuid AND active ORDER BY id`,
        tx,
      ),
    };
  });
}

export async function rawListStudioProductManagement(
  a: Actor,
  m: string,
  p: z.infer<typeof pageInput>,
) {
  return rawCatalogQuery(a, m, ["catalog", "read"], (tx) =>
    rawRows(
      sql`SELECT *,count(*) OVER()::int AS total FROM commerce.product WHERE merchant_id=${m}::uuid AND title ILIKE ${"%" + p.q + "%"} ORDER BY created_at DESC,id LIMIT ${p.limit} OFFSET ${p.offset}`,
      tx,
    ),
  );
}

export async function rawCreateProductDraft(
  a: Actor,
  m: string,
  p: z.infer<typeof productDraftInput>,
  token: string,
) {
  await rawVerifyProductImages(a, p, token);
  return database.transaction(async (tx) => {
    await rawCheckMerchantPermission(a, m, ["catalog"], tx);
    await rawRequireActiveStoreProfileByIdAndMerchantId(p.storeId, m, tx);
    const hash = rawFingerprint(p),
      [old] = await rawRows(
        sql`SELECT id,creation_fingerprint FROM commerce.product WHERE id=${p.id}::uuid FOR UPDATE`,
        tx,
      );
    if (old) {
      if (old.creation_fingerprint !== hash) fail(409, "idempotency_conflict");
      const [owned] = await rawRows(
        sql`SELECT id FROM commerce.product WHERE id=${p.id}::uuid AND merchant_id=${m}::uuid`,
        tx,
      );
      if (!owned) fail(409, "idempotency_conflict");
      return { id: p.id, slug: p.id };
    }
    if (
      p.categoryId &&
      !(
        await rawRows(
          sql`SELECT id FROM commerce.category WHERE id=${p.categoryId}::uuid AND merchant_id=${m}::uuid AND active`,
          tx,
        )
      ).length
    )
      fail(404, "category_not_found");
    if (p.stock > 0) {
      await rawCheckMerchantPermission(a, m, ["inventory"], tx);
      if (
        !(
          await rawRows(
            sql`SELECT id FROM commerce.warehouse WHERE id=${p.warehouseId}::uuid AND merchant_id=${m}::uuid AND store_id=${p.storeId}::uuid AND active`,
            tx,
          )
        ).length
      )
        fail(404, "warehouse_not_found");
    }
    await tx.execute(
      sql`INSERT INTO commerce.product(id,merchant_id,category_id,title,description,kind,status,media_asset_ids,creation_fingerprint) VALUES(${p.id}::uuid,${m}::uuid,${p.categoryId}::uuid,${p.title},${p.description},${p.kind},${p.status},${JSON.stringify(p.mediaAssetIds)}::jsonb,${hash})`,
    );
    const [variant] = await rawRows(
      sql`INSERT INTO commerce.variant(merchant_id,product_id,sku,title,price_minor,stock_managed) VALUES(${m}::uuid,${p.id}::uuid,${p.sku},${p.title},${p.priceMinor},${p.kind === "physical"}) RETURNING id`,
      tx,
    );
    if (p.stock > 0) {
      await tx.execute(
        sql`INSERT INTO commerce.balance(warehouse_id,variant_id,on_hand) VALUES(${p.warehouseId}::uuid,${variant!.id}::uuid,${p.stock})`,
      );
      await tx.execute(
        sql`INSERT INTO commerce.movement(merchant_id,warehouse_id,variant_id,quantity,reason,command_key,fingerprint) VALUES(${m}::uuid,${p.warehouseId}::uuid,${variant!.id}::uuid,${p.stock},'initial',${"initial:" + p.id},${hash})`,
      );
    }
    await rawEmit(tx, m, "commerce.product.changed", p.id);
    return { id: p.id, slug: p.id };
  });
}
