import {sql} from "drizzle-orm";
import { rawRows } from "@/database"
import { rawCatalogQuery } from "@/models/index"
import type {Actor} from "@/utils/interface";
export async function listVariant(actor:Actor,merchantId:string,ids:string[]){
 return rawCatalogQuery(actor,merchantId,["catalog","inventory","read"],tx=>rawRows(sql`SELECT id,product_id,sku,title,price_minor,active FROM commerce.variant WHERE merchant_id=${merchantId}::uuid AND id IN(${sql.join(ids.map(id=>sql`${id}::uuid`),sql`, `)}) ORDER BY id`,tx));
}
