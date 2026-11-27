import { sql } from "drizzle-orm"
import { database } from "@/database"
import { rawRequireMerchantProfileById } from "@/models/merchant-profile"
import { rawRows, rawMerchantCommand } from "@/models/index"
import { fail } from "@/lib/errors"
import { type Actor } from "@/utils/interface"
import { type categoryInput, type pageInput } from "@/schemas/commerce"
import { type z } from "@gorth-com/structure/cores/zod"

export async function rawCreateCategory(
  a: Actor,
  m: string,
  p: z.infer<typeof categoryInput>,
) {
  return rawMerchantCommand(a, m, ["catalog"], async (tx) => {
    if (
      p.parentId &&
      !(
        await rawRows(
          sql`SELECT id FROM commerce.category WHERE id=${p.parentId}::uuid AND merchant_id=${m}::uuid AND active`,
          tx,
        )
      ).length
    )
      fail(404, "parent_not_found");
    return (
      await rawRows(
        sql`INSERT INTO commerce.category(merchant_id,parent_id,name,slug) VALUES(${m}::uuid,${p.parentId}::uuid,${p.name},${p.slug}) RETURNING *`,
        tx,
      )
    )[0];
  });
}

export async function rawListCategory(
  a: Actor,
  m: string,
  p: z.infer<typeof pageInput>,
) {
  return database.transaction(async (tx) => {
    await rawRequireMerchantProfileById(m, tx);
    return rawRows(
      sql`SELECT * FROM commerce.category WHERE merchant_id=${m}::uuid AND active ORDER BY name,id LIMIT ${p.limit} OFFSET ${p.offset}`,
      tx,
    );
  });
}

export async function rawEditCategory(
  a: Actor,
  m: string,
  id: string,
  p: z.infer<typeof categoryInput>,
) {
  return rawMerchantCommand(a, m, ["catalog"], async (tx) => {
    if (p.parentId) {
      const ancestors = await rawRows(
        sql`WITH RECURSIVE parent AS(SELECT id,parent_id FROM commerce.category WHERE id=${p.parentId}::uuid AND merchant_id=${m}::uuid UNION SELECT c.id,c.parent_id FROM commerce.category c JOIN parent p ON p.parent_id=c.id WHERE c.merchant_id=${m}::uuid) SELECT id FROM parent`,
        tx,
      );
      if (!ancestors.length) fail(404, "parent_not_found");
      if (ancestors.some((row) => row.id === id)) fail(409, "category_cycle");
    }
    const r = await rawRows(
      sql`UPDATE commerce.category SET name=${p.name},slug=${p.slug},parent_id=${p.parentId}::uuid WHERE id=${id}::uuid AND merchant_id=${m}::uuid RETURNING *`,
      tx,
    );
    if (!r.length) fail(404, "category_not_found");
    return r[0];
  });
}
