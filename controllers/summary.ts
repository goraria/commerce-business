import {uuid} from "@/schemas/commerce";
import {getMerchantSummary as getMerchantSummaryServices} from "@/services/summary";
import type {ApiContext} from "@/types/auth";
export async function actGetMerchantSummary(e:ApiContext){return e.json({data:await getMerchantSummaryServices(e.get("actor")!,uuid.parse(e.req.param("merchantId")))});}
