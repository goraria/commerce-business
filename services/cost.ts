import {sql} from "drizzle-orm";
import { rawRows } from "@/database"
import { rawCatalogQuery, rawStorePermissionPredicate } from "@/models/index"
import type {Actor} from "@/utils/interface";
export async function getVariantCost(a:Actor,m:string,ids:string[]){
return rawCatalogQuery(a,m,["inventory","finance"],tx=>rawRows(sql`SELECT v.id,v.sku,v.attributes->>'unit' AS unit,m.currency,p.unit_cost_minor AS "unitCostMinor" FROM commerce.variant v JOIN commerce.merchant_profile m ON m.id=v.merchant_id LEFT JOIN LATERAL(SELECT i.unit_cost_minor FROM commerce.purchase_item i JOIN commerce.purchase po ON po.id=i.purchase_id JOIN commerce.warehouse cw ON cw.id=po.warehouse_id WHERE i.variant_id=v.id AND po.merchant_id=m.id AND po.status='received' AND ${rawStorePermissionPredicate(a,sql`cw.merchant_id`,sql`cw.store_id`,["inventory","finance"])} ORDER BY po.created_at DESC,po.id DESC LIMIT 1) p ON true WHERE v.merchant_id=${m}::uuid AND v.id IN(${sql.join(ids.map(id=>sql`${id}::uuid`),sql`,`)}) ORDER BY v.id`,tx));
}
