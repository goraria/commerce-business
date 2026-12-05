import { sql } from "drizzle-orm";
import { rawRows } from "@/database"
import { rawMerchantQuery, rawCheckMerchantPermission, rawCheckStorePermission, rawCheckWarehousePermission } from "@/models/index"
import { fail } from "@/lib/errors"
import { rawEmit } from "@/models/outbox"
import type { Actor } from "@/utils/interface";
export async function setState(
  a: Actor,
  m: string,
  resource: "store" | "warehouse" | "tax" | "promotion" | "category",
  id: string,
  active: boolean,
) {
  const role = {
    store: [],
    warehouse: ["inventory"],
    tax: ["finance"],
    promotion: ["finance"],
    category: ["catalog"],
  }[resource];
  return rawMerchantQuery(a,m,async (tx) => {
    if(resource==="store")await rawCheckStorePermission(a,m,id,[],tx,false);
    else if(resource==="warehouse")await rawCheckWarehousePermission(a,m,id,["inventory"],tx);
    else await rawCheckMerchantPermission(a,m,role,tx);
    if (
      resource === "warehouse" &&
      !active &&
      (
        await rawRows(
          sql`SELECT 1 FROM commerce.balance WHERE warehouse_id=${id}::uuid AND reserved>0 LIMIT 1`,
          tx,
        )
      ).length
    )
      fail(409, "warehouse_has_reservations");
    const result = await rawRows(
      sql`UPDATE ${sql.identifier("commerce")}.${sql.identifier(resource==="store"?"store_profile":resource)} SET active=${active} WHERE id=${id}::uuid AND merchant_id=${m}::uuid RETURNING *`,
      tx,
    );
    if (!result.length) fail(404, "resource_not_found");
    await rawEmit(tx, m, "commerce." + resource + ".changed", id);
    return result[0];
  });
}
