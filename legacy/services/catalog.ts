import { sql } from "drizzle-orm";
import { database } from "@/database";
import { verifyProductImages } from "@/services/product-draft";
import {
  checkMerchant,
  checkVariant,
  rows,
  fail,
  merchantWrite,
  catalogRead,
  emit,
} from "@/services/helper";
import type { Actor } from "@/types/auth";
import type {
  categoryInput,
  attributeInput,
  productInput,
  productEditInput,
  variantInput,
  variantEditInput,
  pageInput,
} from "@/schemas/commerce";
import type { z } from "@gorth-com/structure/cores/zod";
export async function createCategory(
  a: Actor,
  m: string,
  p: z.infer<typeof categoryInput>,
) {
  return merchantWrite(a, m, ["catalog"], async (tx) => {
    if (
      p.parentId &&
      !(
        await rows(
          sql`SELECT id FROM commerce.category WHERE id=${p.parentId}::uuid AND merchant_id=${m}::uuid AND active`,
          tx,
        )
      ).length
    )
      fail(404, "parent_not_found");
    return (
      await rows(
        sql`INSERT INTO commerce.category(merchant_id,parent_id,name,slug) VALUES(${m}::uuid,${p.parentId}::uuid,${p.name},${p.slug}) RETURNING *`,
        tx,
      )
    )[0];
  });
}
export async function listCategory(
  a: Actor,
  m: string,
  p: z.infer<typeof pageInput>,
) {
  return database.transaction(async (tx) => {
    await checkMerchant(m, tx);
    return rows(
      sql`SELECT * FROM commerce.category WHERE merchant_id=${m}::uuid AND active ORDER BY name,id LIMIT ${p.limit} OFFSET ${p.offset}`,
      tx,
    );
  });
}
export async function createAttribute(
  a: Actor,
  m: string,
  p: z.infer<typeof attributeInput>,
) {
  return merchantWrite(
    a,
    m,
    ["catalog"],
    async (tx) =>
      (
        await rows(
          sql`INSERT INTO commerce.attribute(merchant_id,code,name,kind,choices) VALUES(${m}::uuid,${p.code},${p.name},${p.kind},${JSON.stringify(p.choices)}::jsonb) RETURNING *`,
          tx,
        )
      )[0],
  );
}
export async function listAttribute(
  a: Actor,
  m: string,
  p: z.infer<typeof pageInput>,
) {
  return catalogRead(a, m, ["catalog", "viewer"], (tx) =>
    rows(
      sql`SELECT * FROM commerce.attribute WHERE merchant_id=${m}::uuid ORDER BY code LIMIT ${p.limit} OFFSET ${p.offset}`,
      tx,
    ),
  );
}
export async function createProduct(
  a: Actor,
  m: string,
  p: z.infer<typeof productInput>,
) {
  if (p.mediaAssetIds.length) fail(422, "create_product_then_attach_media");
  return merchantWrite(a, m, ["catalog"], async (tx) => {
    if (
      p.categoryId &&
      !(
        await rows(
          sql`SELECT id FROM commerce.category WHERE id=${p.categoryId}::uuid AND merchant_id=${m}::uuid AND active`,
          tx,
        )
      ).length
    )
      fail(404, "category_not_found");
    const [v] = await rows(
      sql`INSERT INTO commerce.product(merchant_id,category_id,title,description,kind,media_asset_ids,option_groups) VALUES(${m}::uuid,${p.categoryId}::uuid,${p.title},${p.description},${p.kind},${JSON.stringify(p.mediaAssetIds)}::jsonb,${JSON.stringify(p.optionGroups)}::jsonb) RETURNING *`,
      tx,
    );
    return v;
  });
}
export async function editProduct(
  a: Actor,
  m: string,
  id: string,
  p: z.infer<typeof productEditInput>,
  token = "",
) {
  return merchantWrite(a, m, ["catalog"], async (tx) => {
    const [old] = await rows(
      sql`SELECT * FROM commerce.product WHERE id=${id}::uuid AND merchant_id=${m}::uuid FOR UPDATE`,
      tx,
    );
    if (!old) fail(404, "product_not_found");
    if (old.version !== p.version) fail(409, "version_conflict");
    if (
      p.mediaAssetIds &&
      JSON.stringify(p.mediaAssetIds) !== JSON.stringify(old.media_asset_ids)
    )
      await verifyProductImages(
        a,
        { id, mediaAssetIds: p.mediaAssetIds },
        token,
      );
    if (
      p.categoryId &&
      !(
        await rows(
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
        await rows(
          sql`SELECT id FROM commerce.variant WHERE product_id=${id}::uuid`,
          tx,
        )
      ).length
    )
      fail(409, "product_kind_immutable_with_variants");
    if (
      p.status === "active" &&
      !(
        await rows(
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
    const [v] = await rows(
      sql`UPDATE commerce.product SET title=${merged.title},description=${merged.description},kind=${merged.kind},category_id=${p.categoryId === undefined ? old.category_id : p.categoryId}::uuid,media_asset_ids=${JSON.stringify(p.mediaAssetIds ?? old.media_asset_ids)}::jsonb,option_groups=${JSON.stringify(p.optionGroups ?? old.option_groups)}::jsonb,status=${p.status ?? old.status},version=version+1 WHERE id=${id}::uuid RETURNING *`,
      tx,
    );
    await emit(tx, m, "commerce.product.changed", id);
    return v;
  });
}
export async function createVariant(
  a: Actor,
  m: string,
  p: z.infer<typeof variantInput>,
) {
  return merchantWrite(a, m, ["catalog"], async (tx) => {
    const [prod] = await rows(
      sql`SELECT * FROM commerce.product WHERE id=${p.productId}::uuid AND merchant_id=${m}::uuid`,
      tx,
    );
    if (!prod) fail(404, "product_not_found");
    if (prod.kind !== "physical" && p.stockManaged)
      fail(422, "nonphysical_stock_forbidden");
    const defs = await rows(
      sql`SELECT * FROM commerce.attribute WHERE merchant_id=${m}::uuid`,
      tx,
    );
    for (const [code, value] of Object.entries(p.attributes)) {
      const d = defs.find((d) => d.code === code);
      if (
        !d ||
        (d.kind === "choice"
          ? !d.choices.includes(value)
          : typeof value !== d.kind.replace("text", "string"))
      )
        fail(422, "invalid_attribute_value");
    }
    return (
      await rows(
        sql`INSERT INTO commerce.variant(merchant_id,product_id,sku,title,price_minor,stock_managed,attributes) VALUES(${m}::uuid,${p.productId}::uuid,${p.sku},${p.title},${p.priceMinor},${p.stockManaged},${JSON.stringify(p.attributes)}::jsonb) RETURNING *`,
        tx,
      )
    )[0];
  });
}
export async function editVariant(
  a: Actor,
  m: string,
  id: string,
  p: z.infer<typeof variantEditInput>,
) {
  return merchantWrite(a, m, ["catalog"], async (tx) => {
    const v = await checkVariant(id, m, tx);
    if (v.version !== p.version) fail(409, "version_conflict");
    return (
      await rows(
        sql`UPDATE commerce.variant SET price_minor=${p.priceMinor ?? v.price_minor},active=${p.active ?? v.active},version=version+1 WHERE id=${id}::uuid RETURNING *`,
        tx,
      )
    )[0];
  });
}
export async function listProduct(
  a: Actor,
  m: string,
  p: z.infer<typeof pageInput>,
) {
  return database.transaction(async (tx) => {
    await checkMerchant(m, tx);
    return rows(
      sql`SELECT p.id,p.title,p.description,p.kind,p.media_asset_ids,(SELECT min(v.price_minor) FROM commerce.variant v WHERE v.product_id=p.id AND v.active) AS price_minor,count(*) OVER()::int AS total FROM commerce.product p WHERE p.merchant_id=${m}::uuid AND p.status='active' AND p.title ILIKE ${"%" + p.q + "%"} ORDER BY p.created_at DESC,p.id LIMIT ${p.limit} OFFSET ${p.offset}`,
      tx,
    );
  });
}
export async function getProduct(a: Actor, m: string, id: string) {
  return database.transaction(async (tx) => {
    await checkMerchant(m, tx);
    const [p] = await rows(
      sql`SELECT * FROM commerce.product WHERE id=${id}::uuid AND merchant_id=${m}::uuid AND status='active'`,
      tx,
    );
    if (!p) fail(404, "product_not_found");
    return {
      ...p,
      variants: await rows(
        sql`SELECT id,sku,title,price_minor,attributes FROM commerce.variant WHERE product_id=${id}::uuid AND active ORDER BY id`,
        tx,
      ),
    };
  });
}
export async function listStudioProduct(
  a: Actor,
  m: string,
  p: z.infer<typeof pageInput>,
) {
  return catalogRead(a, m, ["catalog", "viewer"], (tx) =>
    rows(
      sql`SELECT *,count(*) OVER()::int AS total FROM commerce.product WHERE merchant_id=${m}::uuid AND title ILIKE ${"%" + p.q + "%"} ORDER BY created_at DESC,id LIMIT ${p.limit} OFFSET ${p.offset}`,
      tx,
    ),
  );
}
export async function editCategory(
  a: Actor,
  m: string,
  id: string,
  p: z.infer<typeof categoryInput>,
) {
  return merchantWrite(a, m, ["catalog"], async (tx) => {
    if (p.parentId) {
      const ancestors = await rows(
        sql`WITH RECURSIVE parent AS(SELECT id,parent_id FROM commerce.category WHERE id=${p.parentId}::uuid AND merchant_id=${m}::uuid UNION SELECT c.id,c.parent_id FROM commerce.category c JOIN parent p ON p.parent_id=c.id WHERE c.merchant_id=${m}::uuid) SELECT id FROM parent`,
        tx,
      );
      if (!ancestors.length) fail(404, "parent_not_found");
      if (ancestors.some((row) => row.id === id)) fail(409, "category_cycle");
    }
    const r = await rows(
      sql`UPDATE commerce.category SET name=${p.name},slug=${p.slug},parent_id=${p.parentId}::uuid WHERE id=${id}::uuid AND merchant_id=${m}::uuid RETURNING *`,
      tx,
    );
    if (!r.length) fail(404, "category_not_found");
    return r[0];
  });
}
