import {uuid} from "@/schemas/commerce";
import {getMerchantSummary as getMerchantSummaryServices} from "@/services/summary";
import type { Event } from "@/modules/utils/interface";
export async function actGetMerchantSummary(e:Event){return e.json({data:await getMerchantSummaryServices(e.get("actor")!,uuid.parse(e.req.param("merchantId")))});}
