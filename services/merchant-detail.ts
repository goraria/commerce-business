import { sql } from "drizzle-orm";
import { rawRows } from "@/database"
import { rawCatalogQuery, rawCheckStorePermission, rawCheckWarehousePermission } from "@/models/index"
import { fail } from "@/lib/errors"
import type { Actor } from "@/utils/interface";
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
  const capabilities =
    resource === "warehouse"
      ? ["inventory", "read"]
      : resource === "promotion" || resource === "tax"
        ? ["finance", "catalog", "read"]
        : ["catalog", "inventory", "read"];
  return rawCatalogQuery(a, m, capabilities, async (tx) => {
    if (resource === "store")
      await rawCheckStorePermission(a, m, id, capabilities, tx);
    if (resource === "warehouse")
      await rawCheckWarehousePermission(a, m, id, capabilities, tx);
    const result = await rawRows(
      sql`SELECT ${merchantDetailSelections[resource]} FROM ${sql.identifier("commerce")}.${sql.identifier(resource === "store" ? "store_profile" : resource)} WHERE merchant_id=${m}::uuid AND id=${id}::uuid`,
      tx,
    );
    if (!result[0]) fail(404, "not_found");
    return result[0];
  });
}
