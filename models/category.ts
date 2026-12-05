import { and, eq, sql } from "drizzle-orm"
import { database } from "@/database"
import { categories } from "@/database/schema"
import { rawRequireMerchantProfileById } from "@/models/merchant-profile"
import { rawDatabaseColumns, rawMerchantCommand } from "@/models/index"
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
        await tx.select({ id: categories.id }).from(categories).where(and(
          eq(categories.id, p.parentId), eq(categories.merchantId, m), eq(categories.active, true),
        ))
      ).length
    )
      fail(404, "parent_not_found");
    return (
      await tx.insert(categories).values({ merchantId: m, parentId: p.parentId ?? null, name: p.name, slug: p.slug })
        .returning(rawDatabaseColumns(categories))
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
    return tx.select(rawDatabaseColumns(categories)).from(categories)
      .where(and(eq(categories.merchantId, m), eq(categories.active, true)))
      .orderBy(categories.name, categories.id).limit(p.limit).offset(p.offset);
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
      const fields = { id: categories.id, parentId: categories.parentId };
      const anchor = tx.select(fields).from(categories)
        .where(and(eq(categories.id, p.parentId), eq(categories.merchantId, m)));
      const parent = tx.$with("category_parents").as(anchor);
      const traversal = anchor.union(
        tx.select(fields).from(categories).innerJoin(parent, eq(parent.parentId, categories.id))
          .where(eq(categories.merchantId, m)),
      );
      const result = tx.select({ id: parent.id }).from(parent);
      const parentIds = sql<string[]>`array(with recursive category_parents as (${traversal}) ${result})`;
      const [ancestors] = await tx.select({ ids: parentIds }).from(sql`(values (1)) as category_scope(value)`);
      if (!ancestors?.ids.length) fail(404, "parent_not_found");
      if (ancestors.ids.includes(id)) fail(409, "category_cycle");
    }
    const r = await tx.update(categories).set({ name: p.name, slug: p.slug, parentId: p.parentId ?? null })
      .where(and(eq(categories.id, id), eq(categories.merchantId, m))).returning(rawDatabaseColumns(categories));
    if (!r.length) fail(404, "category_not_found");
    return r[0];
  });
}
