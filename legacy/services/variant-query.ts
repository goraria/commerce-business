import {sql} from "drizzle-orm";
import {catalogRead,rows} from "@/services/helper";
import type {Actor} from "@/types/auth";
export async function listVariant(actor:Actor,merchantId:string,ids:string[]){
 return catalogRead(actor,merchantId,["catalog","inventory","viewer"],tx=>rows(sql`SELECT id,product_id,sku,title,price_minor,active FROM commerce.variant WHERE merchant_id=${merchantId}::uuid AND id IN(${sql.join(ids.map(id=>sql`${id}::uuid`),sql`, `)}) ORDER BY id`,tx));
}
