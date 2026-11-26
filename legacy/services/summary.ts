import {sql} from "drizzle-orm";
import {rows,merchantWrite,checkMerchant} from "@/services/helper";
import type {Actor} from "@/types/auth";
export async function getMerchantSummary(a:Actor,m:string){
return merchantWrite(a,m,["finance"],async tx=>{
 const merchant=await checkMerchant(m,tx);
 const [total]=await rows<{orders:number;customers:number;paidMinor:number;refundedMinor:number}>(sql`SELECT count(*)::int AS orders,count(DISTINCT customer_id)::int AS customers,coalesce(sum(CASE WHEN payment_status IN('paid','partially_refunded','refunded') THEN total_minor ELSE 0 END),0)::float8 AS "paidMinor",coalesce(sum(refunded_minor),0)::float8 AS "refundedMinor" FROM commerce."order" WHERE merchant_id=${m}::uuid AND created_at>=now()-interval '30 days'`,tx);
 const days=await rows(sql`SELECT (created_at AT TIME ZONE 'UTC')::date::text AS "day",count(*)::int orders,coalesce(sum(CASE WHEN payment_status IN('paid','partially_refunded','refunded') THEN total_minor ELSE 0 END),0)::float8 AS "paidMinor" FROM commerce."order" WHERE merchant_id=${m}::uuid AND created_at>=now()-interval '30 days' GROUP BY 1 ORDER BY 1`,tx);
 return {...total,currency:merchant.currency,days};
});
}
