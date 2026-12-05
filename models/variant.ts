import { and, eq, sql } from "drizzle-orm"
import { type Executor } from "@/database"
import { attributes, products, variants } from "@/database/schema"
import { fail } from "@/lib/errors"
import { rawDatabaseColumns, rawMerchantCommand } from "@/models/index"
import { type Actor } from "@/utils/interface"
import type { OptionGroup } from "@/utils/pricing"
import { type variantInput, type variantEditInput } from "@/schemas/commerce"
import { type z } from "@gorth-com/structure/cores/zod"

export async function rawCreateVariant(
  a: Actor,
  m: string,
  p: z.infer<typeof variantInput>,
) {
  return rawMerchantCommand(a, m, ["catalog"], async (tx) => {
    const [prod] = await tx.select({ kind: products.kind }).from(products)
      .where(and(eq(products.id, p.productId), eq(products.merchantId, m)));
    if (!prod) fail(404, "product_not_found");
    if (prod.kind !== "physical" && p.stockManaged)
      fail(422, "nonphysical_stock_forbidden");
    const defs = await tx.select().from(attributes).where(eq(attributes.merchantId, m));
    for (const [code, value] of Object.entries(p.attributes)) {
      const d = defs.find((d) => d.code === code);
      if (
        !d ||
        (d.kind === "choice"
          ? !(d.choices as unknown[]).includes(value)
          : typeof value !== d.kind.replace("text", "string"))
      )
        fail(422, "invalid_attribute_value");
    }
    return (
      await tx.insert(variants).values({
        merchantId: m, productId: p.productId, sku: p.sku, title: p.title,
        priceMinor: p.priceMinor, stockManaged: p.stockManaged, attributes: p.attributes,
      }).returning(rawDatabaseColumns(variants))
    )[0];
  });
}

export async function rawEditVariant(
  a: Actor,
  m: string,
  id: string,
  p: z.infer<typeof variantEditInput>,
) {
  return rawMerchantCommand(a, m, ["catalog"], async (tx) => {
    const v = await rawRequireVariantByIdAndMerchantId(id, m, tx);
    if (v.version !== p.version) fail(409, "version_conflict");
    return (
      await tx.update(variants).set({
        priceMinor: p.priceMinor ?? sql`${v.price_minor}::bigint`,
        active: p.active ?? v.active, version: sql`${variants.version}+1`,
      }).where(eq(variants.id, id)).returning(rawDatabaseColumns(variants))
    )[0];
  });
}

export async function rawRequireVariantByIdAndMerchantId(
  id: string,
  merchantId: string,
  tx: Executor,
  published = false,
) {
  const [v] = await tx.select({
    ...rawDatabaseColumns(variants), active: variants.active, version: variants.version,
    price_minor: sql<string>`${variants.priceMinor}::text`,
    sku: variants.sku, title: variants.title, stock_managed: variants.stockManaged,
    product_title: products.title, option_groups: sql<OptionGroup[]>`${products.optionGroups}`,
    kind: products.kind, product_status: products.status,
  }).from(variants).innerJoin(products, eq(products.id, variants.productId)).where(and(
    eq(variants.id, id), eq(variants.merchantId, merchantId), eq(products.merchantId, variants.merchantId),
  )).for("update", { of: [variants, products] });
  if (!v || (published && (!v.active || v.product_status !== "active")))
    fail(404, "variant_not_found");
  return v;
}
