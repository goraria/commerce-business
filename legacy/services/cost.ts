import {sql} from "drizzle-orm";
import {catalogRead,rows,storeAccessPredicate} from "@/services/helper";
import type {Actor} from "@/types/auth";
export async function getVariantCost(a:Actor,m:string,ids:string[]){
return catalogRead(a,m,["inventory","finance"],tx=>rows(sql`SELECT v.id,v.sku,v.attributes->>'unit' AS unit,m.currency,p.unit_cost_minor AS "unitCostMinor" FROM commerce.variant v JOIN commerce.organization m ON m.id=v.merchant_id LEFT JOIN LATERAL(SELECT i.unit_cost_minor FROM commerce.purchase_item i JOIN commerce.purchase po ON po.id=i.purchase_id JOIN commerce.warehouse cw ON cw.id=po.warehouse_id WHERE i.variant_id=v.id AND po.merchant_id=m.id AND po.status='received' AND ${storeAccessPredicate(a,sql`cw.merchant_id`,sql`cw.store_id`,["inventory","finance"])} ORDER BY po.created_at DESC,po.id DESC LIMIT 1) p ON true WHERE v.merchant_id=${m}::uuid AND v.id IN(${sql.join(ids.map(id=>sql`${id}::uuid`),sql`,`)}) ORDER BY v.id`,tx));
}
