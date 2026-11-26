import {getRouterParam} from "nitro/h3";
import {uuid} from "@/schemas/commerce";
import {getMerchantSummary as getMerchantSummaryServices} from "@/services/summary";
import type {AppEvent} from "@/types/auth";
export async function getMerchantSummary(e:AppEvent){return Response.json({data:await getMerchantSummaryServices(e.context.actor!,uuid.parse(getRouterParam(e,"merchantId")))});}
