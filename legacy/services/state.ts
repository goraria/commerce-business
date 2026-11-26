import { sql } from "drizzle-orm";
import { rows, fail, memberRead,checkMember,checkStoreMember,checkWarehouseAccess, emit } from "@/services/helper";
import type { Actor } from "@/types/auth";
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
  return memberRead(a,m,async (tx) => {
    if(resource==="store")await checkStoreMember(a,m,id,[],tx);
    else if(resource==="warehouse")await checkWarehouseAccess(a,m,id,["inventory"],tx);
    else await checkMember(a,m,role,tx);
    if (
      resource === "warehouse" &&
      !active &&
      (
        await rows(
          sql`SELECT 1 FROM commerce.balance WHERE warehouse_id=${id}::uuid AND reserved>0 LIMIT 1`,
          tx,
        )
      ).length
    )
      fail(409, "warehouse_has_reservations");
    const result = await rows(
      sql`UPDATE ${sql.identifier("commerce")}.${sql.identifier(resource==="store"?"team":resource)} SET active=${active} WHERE id=${id}::uuid AND ${sql.identifier(resource==="store"?"organization_id":"merchant_id")}=${m}::uuid RETURNING *`,
      tx,
    );
    if (!result.length) fail(404, "resource_not_found");
    await emit(tx, m, "commerce." + resource + ".changed", id);
    return result[0];
  });
}
