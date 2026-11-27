import { sql } from "drizzle-orm"
import { rawRows, rawMerchantCommand, rawCatalogQuery } from "@/models/index"
import { type Actor } from "@/utils/interface"
import { type attributeInput, type pageInput } from "@/schemas/commerce"
import { type z } from "@gorth-com/structure/cores/zod"

export async function rawCreateAttribute(
  a: Actor,
  m: string,
  p: z.infer<typeof attributeInput>,
) {
  return rawMerchantCommand(
    a,
    m,
    ["catalog"],
    async (tx) =>
      (
        await rawRows(
          sql`INSERT INTO commerce.attribute(merchant_id,code,name,kind,choices) VALUES(${m}::uuid,${p.code},${p.name},${p.kind},${JSON.stringify(p.choices)}::jsonb) RETURNING *`,
          tx,
        )
      )[0],
  );
}

export async function rawListAttribute(
  a: Actor,
  m: string,
  p: z.infer<typeof pageInput>,
) {
  return rawCatalogQuery(a, m, ["catalog", "read"], (tx) =>
    rawRows(
      sql`SELECT * FROM commerce.attribute WHERE merchant_id=${m}::uuid ORDER BY code LIMIT ${p.limit} OFFSET ${p.offset}`,
      tx,
    ),
  );
}
