import { sql } from "drizzle-orm";
import { database } from "@/database";
import {
  rows,
  checkMember,
  checkStore,
  fail,
  fingerprint,
  emit,
} from "@/services/helper";
import type { Actor } from "@/types/auth";
import type { productDraftInput } from "@/schemas/product-draft";
import type { z } from "@gorth-com/structure/cores/zod";
import { mediaUrl, nodeEnv } from "@/utils/environment";
export async function verifyProductImages(
  a: Actor,
  p: Pick<z.infer<typeof productDraftInput>, "id" | "mediaAssetIds">,
  token: string,
) {
  if (!p.mediaAssetIds.length) return;
  if (!mediaUrl) fail(503, "media_not_configured");
  const u = new URL(mediaUrl);
  if (
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    u.pathname !== "/" ||
    (u.protocol !== "https:" &&
      (nodeEnv === "production" ||
        u.protocol !== "http:" ||
        !["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)))
  )
    fail(503, "invalid_media_configuration");
  const url = new URL("/media/asset", u);
  url.search = new URLSearchParams({
    owner: "me",
    resourceType: a.application + "-product",
    resourceId: p.id,
    type: "image",
    status: "ready",
    visibility: "public",
    limit: "24",
  }).toString();
  let result: Response;
  try {
    result = await fetch(url, {
      headers: { Authorization: "Bearer " + token },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    fail(503, "media_unavailable");
  }
  if (!result.ok) fail(403, "media_verification_failed");
  const payload = (await result.json()) as { data?: Array<{ id: string }> },
    ids = new Set(payload.data?.map((x) => x.id) ?? []);
  if (p.mediaAssetIds.some((id) => !ids.has(id)))
    fail(422, "invalid_product_image");
}
export async function createProductDraft(
  a: Actor,
  m: string,
  p: z.infer<typeof productDraftInput>,
  token: string,
) {
  await verifyProductImages(a, p, token);
  return database.transaction(async (tx) => {
    await checkMember(a, m, ["catalog"], tx);
    await checkStore(p.storeId, m, tx);
    const hash = fingerprint(p),
      [old] = await rows(
        sql`SELECT id,creation_fingerprint FROM commerce.product WHERE id=${p.id}::uuid FOR UPDATE`,
        tx,
      );
    if (old) {
      if (old.creation_fingerprint !== hash) fail(409, "idempotency_conflict");
      const [owned] = await rows(
        sql`SELECT id FROM commerce.product WHERE id=${p.id}::uuid AND merchant_id=${m}::uuid`,
        tx,
      );
      if (!owned) fail(409, "idempotency_conflict");
      return { id: p.id, slug: p.id };
    }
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
    if (p.stock > 0) {
      await checkMember(a, m, ["inventory"], tx);
      if (
        !(
          await rows(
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
    const [variant] = await rows(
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
    await emit(tx, m, "commerce.product.changed", p.id);
    return { id: p.id, slug: p.id };
  });
}
