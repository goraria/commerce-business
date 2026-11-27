import { sql } from "drizzle-orm"
import { type Executor } from "@/database"
import { fail } from "@/lib/errors"
import { rawRows, rawMerchantCommand } from "@/models/index"
import { type Actor } from "@/utils/interface"
import { type variantInput, type variantEditInput } from "@/schemas/commerce"
import { type z } from "@gorth-com/structure/cores/zod"

export async function rawCreateVariant(
  a: Actor,
  m: string,
  p: z.infer<typeof variantInput>,
) {
  return rawMerchantCommand(a, m, ["catalog"], async (tx) => {
    const [prod] = await rawRows(
      sql`SELECT * FROM commerce.product WHERE id=${p.productId}::uuid AND merchant_id=${m}::uuid`,
      tx,
    );
    if (!prod) fail(404, "product_not_found");
    if (prod.kind !== "physical" && p.stockManaged)
      fail(422, "nonphysical_stock_forbidden");
    const defs = await rawRows(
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
      await rawRows(
        sql`INSERT INTO commerce.variant(merchant_id,product_id,sku,title,price_minor,stock_managed,attributes) VALUES(${m}::uuid,${p.productId}::uuid,${p.sku},${p.title},${p.priceMinor},${p.stockManaged},${JSON.stringify(p.attributes)}::jsonb) RETURNING *`,
        tx,
      )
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
      await rawRows(
        sql`UPDATE commerce.variant SET price_minor=${p.priceMinor ?? v.price_minor},active=${p.active ?? v.active},version=version+1 WHERE id=${id}::uuid RETURNING *`,
        tx,
      )
    )[0];
  });
}

export async function rawRequireVariantByIdAndMerchantId(
  id: string,
  merchantId: string,
  tx: Executor,
  published = false,
) {
  const [v] = await rawRows(
    sql`SELECT v.*,p.title AS product_title,p.option_groups,p.kind,p.status AS product_status FROM commerce.variant v JOIN commerce.product p ON p.id=v.product_id WHERE v.id=${id}::uuid AND v.merchant_id=${merchantId}::uuid AND p.merchant_id=v.merchant_id FOR UPDATE OF v,p`,
    tx,
  );
  if (!v || (published && (!v.active || v.product_status !== "active")))
    fail(404, "variant_not_found");
  return v;
}
