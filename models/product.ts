import { and, desc, eq, ilike, min, sql } from "drizzle-orm"
import { database, type Executor } from "@/database"
import { balances, categories, movements, products, variants, warehouses } from "@/database/schema"
import { rawRequireMerchantProfileById } from "@/models/merchant-profile"
import { rawDatabaseColumns, rawMerchantCommand, rawCatalogQuery, rawCheckMerchantPermission, rawFingerprint } from "@/models/index"
import { fail } from "@/lib/errors"
import { rawEmit } from "@/models/outbox"
import { rawRequireActiveStoreProfileByIdAndMerchantId } from "@/models/store-profile"
import { type Actor } from "@/utils/interface"
import { type productInput, type productEditInput, type pageInput } from "@/schemas/commerce"
import { type z } from "@gorth-com/structure/cores/zod"
import { type productDraftInput } from "@/schemas/product-draft"
import { rawVerifyProductImages } from "@/services/product-media"

async function assertActiveCategory(tx: Executor, categoryId: string | null | undefined, merchantId: string) {
  if (!categoryId) return;
  const [category] = await tx.select({ id: categories.id }).from(categories).where(and(
    eq(categories.id, categoryId), eq(categories.merchantId, merchantId), eq(categories.active, true),
  ));
  if (!category) fail(404, "category_not_found");
}

export async function rawCreateProduct(a: Actor, m: string, p: z.infer<typeof productInput>) {
  if (p.mediaAssetIds.length) fail(422, "create_product_then_attach_media");
  return rawMerchantCommand(a, m, ["catalog"], async (tx) => {
    await assertActiveCategory(tx, p.categoryId, m);
    const [product] = await tx.insert(products).values({
      merchantId: m, categoryId: p.categoryId ?? null, title: p.title, description: p.description,
      kind: p.kind, mediaAssetIds: p.mediaAssetIds, optionGroups: p.optionGroups,
    }).returning(rawDatabaseColumns(products));
    return product;
  });
}

export async function rawEditProduct(a: Actor, m: string, id: string, p: z.infer<typeof productEditInput>, token = "") {
  return rawMerchantCommand(a, m, ["catalog"], async (tx) => {
    const [old] = await tx.select().from(products).where(and(eq(products.id, id), eq(products.merchantId, m))).for("update");
    if (!old) fail(404, "product_not_found");
    if (old.version !== p.version) fail(409, "version_conflict");
    if (p.mediaAssetIds && JSON.stringify(p.mediaAssetIds) !== JSON.stringify(old.mediaAssetIds))
      await rawVerifyProductImages(a, {
        id, mediaAssetIds: p.mediaAssetIds.filter((assetId) => !(old.mediaAssetIds as string[]).includes(assetId)),
      }, token);
    await assertActiveCategory(tx, p.categoryId, m);
    if (p.kind && p.kind !== old.kind) {
      const [variant] = await tx.select({ id: variants.id }).from(variants).where(eq(variants.productId, id)).limit(1);
      if (variant) fail(409, "product_kind_immutable_with_variants");
    }
    if (p.status === "active") {
      const [active] = await tx.select({ id: variants.id }).from(variants)
        .where(and(eq(variants.productId, id), eq(variants.active, true))).limit(1);
      if (!active) fail(409, "active_variant_required");
    }
    const [product] = await tx.update(products).set({
      title: p.title ?? old.title, description: p.description ?? old.description, kind: p.kind ?? old.kind,
      categoryId: p.categoryId === undefined ? old.categoryId : p.categoryId,
      mediaAssetIds: p.mediaAssetIds ?? old.mediaAssetIds, optionGroups: p.optionGroups ?? old.optionGroups,
      status: p.status ?? old.status, version: sql`${products.version}+1`,
    }).where(eq(products.id, id)).returning(rawDatabaseColumns(products));
    await rawEmit(tx, m, "commerce.product.changed", id);
    return product;
  });
}

export async function rawListProduct(a: Actor, m: string, p: z.infer<typeof pageInput>) {
  return database.transaction(async (tx) => {
    await rawRequireMerchantProfileById(m, tx);
    const minimum = tx.select({ price: min(variants.priceMinor) }).from(variants)
      .where(and(eq(variants.productId, products.id), eq(variants.active, true)));
    return tx.select({
      id: products.id, title: products.title, description: products.description, kind: products.kind,
      media_asset_ids: products.mediaAssetIds, price_minor: sql<string | null>`(${minimum})::text`,
      total: sql<number>`count(*) over()::int`,
    }).from(products).where(and(eq(products.merchantId, m), eq(products.status, "active"), ilike(products.title, "%" + p.q + "%")))
      .orderBy(desc(products.createdAt), products.id).limit(p.limit).offset(p.offset);
  });
}

export async function rawGetProduct(a: Actor, m: string, id: string) {
  return database.transaction(async (tx) => {
    await rawRequireMerchantProfileById(m, tx);
    const [product] = await tx.select(rawDatabaseColumns(products)).from(products).where(and(
      eq(products.id, id), eq(products.merchantId, m), eq(products.status, "active"),
    ));
    if (!product) fail(404, "product_not_found");
    return {
      ...product,
      variants: await tx.select({
        id: variants.id, sku: variants.sku, title: variants.title,
        price_minor: sql<string>`${variants.priceMinor}::text`, attributes: variants.attributes,
      }).from(variants).where(and(eq(variants.productId, id), eq(variants.active, true))).orderBy(variants.id),
    };
  });
}

export function rawListStudioProductManagement(a: Actor, m: string, p: z.infer<typeof pageInput>) {
  return rawCatalogQuery(a, m, ["catalog", "read"], async (tx) =>
    tx.select({ ...rawDatabaseColumns(products), total: sql<number>`count(*) over()::int` }).from(products)
      .where(and(eq(products.merchantId, m), ilike(products.title, "%" + p.q + "%")))
      .orderBy(desc(products.createdAt), products.id).limit(p.limit).offset(p.offset),
  );
}

export async function rawCreateProductDraft(a: Actor, m: string, p: z.infer<typeof productDraftInput>, token: string) {
  await rawVerifyProductImages(a, p, token);
  return database.transaction(async (tx) => {
    await rawCheckMerchantPermission(a, m, ["catalog"], tx);
    await rawRequireActiveStoreProfileByIdAndMerchantId(p.storeId, m, tx);
    const hash = rawFingerprint(p);
    const [old] = await tx.select({ fingerprint: products.creationFingerprint, merchantId: products.merchantId })
      .from(products).where(eq(products.id, p.id)).for("update");
    if (old) {
      if (old.fingerprint !== hash || old.merchantId !== m) fail(409, "idempotency_conflict");
      return { id: p.id, slug: p.id };
    }
    await assertActiveCategory(tx, p.categoryId, m);
    if (p.stock > 0) {
      await rawCheckMerchantPermission(a, m, ["inventory"], tx);
      const [warehouse] = await tx.select({ id: warehouses.id }).from(warehouses).where(and(
        eq(warehouses.id, sql`${p.warehouseId ?? null}::uuid`), eq(warehouses.merchantId, m),
        eq(warehouses.storeId, p.storeId), eq(warehouses.active, true),
      ));
      if (!warehouse) fail(404, "warehouse_not_found");
    }
    await tx.insert(products).values({
      id: p.id, merchantId: m, categoryId: p.categoryId ?? null, title: p.title, description: p.description,
      kind: p.kind, status: p.status, mediaAssetIds: p.mediaAssetIds, creationFingerprint: hash,
    });
    const [variant] = await tx.insert(variants).values({
      merchantId: m, productId: p.id, sku: p.sku, title: p.title, priceMinor: p.priceMinor, stockManaged: p.kind === "physical",
    }).returning({ id: variants.id });
    if (p.stock > 0) {
      await tx.insert(balances).values({ warehouseId: p.warehouseId!, variantId: variant!.id, onHand: p.stock });
      await tx.insert(movements).values({
        merchantId: m, warehouseId: p.warehouseId!, variantId: variant!.id, quantity: p.stock,
        reason: "initial", commandKey: "initial:" + p.id, fingerprint: hash,
      });
    }
    await rawEmit(tx, m, "commerce.product.changed", p.id);
    return { id: p.id, slug: p.id };
  });
}
