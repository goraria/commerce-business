import { sql } from "drizzle-orm";
import { catalogRead, rows, storeAccessPredicate } from "@/services/helper";
import { merchantDetailSelections } from "@/schemas/merchant-detail";
import type { Actor } from "@/types/auth";
import type { z } from "@gorth-com/structure/cores/zod";
import type { pageInput } from "@/schemas/commerce";
import type { merchantDetailResource } from "@/schemas/merchant-detail";
export async function listWorkbench(
  a: Actor,
  m: string,
  resource: z.infer<typeof merchantDetailResource>,
  p: z.infer<typeof pageInput>,
) {
  const roles =
    resource === "warehouse"
      ? ["inventory", "viewer"]
      : resource === "promotion" || resource === "tax"
        ? ["finance", "viewer"]
        : ["catalog", "inventory", "viewer"];
  return catalogRead(a, m, roles, async (tx) => {
    const table = sql`${sql.identifier("commerce")}.${sql.identifier(resource === "store" ? "team" : resource)}`,
      name = sql.identifier(
        resource === "product" || resource === "variant" ? "title" : "name",
      );
    const where = sql`${sql.identifier(resource === "store" ? "organization_id" : "merchant_id")}=${m}::uuid AND ${name} ILIKE ${"%" + p.q + "%"} ${resource === "store" ? sql`AND ${storeAccessPredicate(a, sql`commerce.team.organization_id`, sql`commerce.team.id`, roles)}` : resource === "warehouse" ? sql`AND ${storeAccessPredicate(a, sql`commerce.warehouse.merchant_id`, sql`commerce.warehouse.store_id`, roles)}` : sql``}`;
    const data = await rows(
      sql`SELECT ${merchantDetailSelections[resource]} FROM ${table} WHERE ${where} ORDER BY id LIMIT ${p.limit} OFFSET ${p.offset}`,
      tx,
    );
    const [n] = await rows<{ total: number }>(
      sql`SELECT count(*)::int total FROM ${table} WHERE ${where}`,
      tx,
    );
    return { data, total: n!.total, limit: p.limit, offset: p.offset };
  });
}
