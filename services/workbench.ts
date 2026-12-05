import { sql } from "drizzle-orm";
import { rawRows } from "@/database"
import { rawCatalogQuery, rawStorePermissionPredicate } from "@/models/index"
import { merchantDetailSelections } from "@/schemas/merchant-detail";
import type { Actor } from "@/utils/interface";
import type { z } from "@gorth-com/structure/cores/zod";
import type { scopedPageInput } from "@/schemas/commerce";
import type { merchantDetailResource } from "@/schemas/merchant-detail";
export async function listWorkbench(
  a: Actor,
  m: string,
  resource: z.infer<typeof merchantDetailResource>,
  p: z.infer<typeof scopedPageInput>,
) {
  const capabilities =
    resource === "warehouse"
      ? ["inventory", "read"]
      : resource === "promotion" || resource === "tax"
        ? ["finance", "read"]
        : ["catalog", "inventory", "read"];
  return rawCatalogQuery(a, m, capabilities, async (tx) => {
    const table = sql`${sql.identifier("commerce")}.${sql.identifier(resource === "store" ? "store_profile" : resource)}`,
      name = sql.identifier(
        resource === "product" || resource === "variant" ? "title" : "name",
      );
    const where = sql`${sql.identifier("merchant_id")}=${m}::uuid ${p.storeId && ["store", "warehouse"].includes(resource) ? sql`AND ${sql.identifier(resource === "store" ? "id" : "store_id")}=${p.storeId}::uuid` : sql``} ${resource === "store" && p.teamId ? sql`AND sso_team_id=${p.teamId}::uuid` : sql``} AND ${name} ILIKE ${"%" + p.q + "%"} ${resource === "store" ? sql`AND ${rawStorePermissionPredicate(a, sql`commerce.store_profile.merchant_id`, sql`commerce.store_profile.id`, capabilities)}` : resource === "warehouse" ? sql`AND ${rawStorePermissionPredicate(a, sql`commerce.warehouse.merchant_id`, sql`commerce.warehouse.store_id`, capabilities)}` : sql``}`;
    const data = await rawRows(
      sql`SELECT ${merchantDetailSelections[resource]} FROM ${table} WHERE ${where} ORDER BY id LIMIT ${p.limit} OFFSET ${p.offset}`,
      tx,
    );
    const [n] = await rawRows<{ total: number }>(
      sql`SELECT count(*)::int total FROM ${table} WHERE ${where}`,
      tx,
    );
    return { data, total: n!.total, limit: p.limit, offset: p.offset };
  });
}
