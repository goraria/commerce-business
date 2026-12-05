import { eq } from "drizzle-orm"
import { attributes } from "@/database/schema"
import { rawDatabaseColumns, rawMerchantCommand, rawCatalogQuery } from "@/models/index"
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
        await tx.insert(attributes).values({ merchantId: m, code: p.code, name: p.name, kind: p.kind, choices: p.choices })
          .returning(rawDatabaseColumns(attributes))
      )[0],
  );
}

export async function rawListAttribute(
  a: Actor,
  m: string,
  p: z.infer<typeof pageInput>,
) {
  return rawCatalogQuery(a, m, ["catalog", "read"], (tx) =>
    tx.select(rawDatabaseColumns(attributes)).from(attributes).where(eq(attributes.merchantId, m))
      .orderBy(attributes.code).limit(p.limit).offset(p.offset),
  );
}
