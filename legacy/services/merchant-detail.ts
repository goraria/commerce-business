import { sql } from "drizzle-orm";
import {
  rows,
  catalogRead,
  checkStoreMember,
  checkWarehouseAccess,
  fail,
} from "@/services/helper";
import type { Actor } from "@/types/auth";
import type { z } from "@gorth-com/structure/cores/zod";
import {
  merchantDetailSelections,
  type merchantDetailResource,
} from "@/schemas/merchant-detail";
export async function getMerchantDetail(
  a: Actor,
  m: string,
  resource: z.infer<typeof merchantDetailResource>,
  id: string,
) {
  const roles =
    resource === "warehouse"
      ? ["inventory", "viewer"]
      : resource === "promotion" || resource === "tax"
        ? ["finance", "catalog", "viewer"]
        : ["catalog", "inventory", "viewer"];
  return catalogRead(a, m, roles, async (tx) => {
    if (resource === "store") await checkStoreMember(a, m, id, roles, tx);
    if (resource === "warehouse")
      await checkWarehouseAccess(a, m, id, roles, tx);
    const result = await rows(
      sql`SELECT ${merchantDetailSelections[resource]} FROM ${sql.identifier("commerce")}.${sql.identifier(resource === "store" ? "team" : resource)} WHERE ${sql.identifier(resource === "store" ? "organization_id" : "merchant_id")}=${m}::uuid AND id=${id}::uuid`,
      tx,
    );
    if (!result[0]) fail(404, "not_found");
    return result[0];
  });
}
