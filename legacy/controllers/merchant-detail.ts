import {getRouterParam} from "nitro/h3";
import {uuid} from "@/schemas/commerce";
import {merchantDetailResource} from "@/schemas/merchant-detail";
import {getMerchantDetail as getMerchantDetailServices} from "@/services/merchant-detail";
import type {AppEvent} from "@/types/auth";
export async function getMerchantDetail(e:AppEvent){return Response.json({data:await getMerchantDetailServices(e.context.actor!,uuid.parse(getRouterParam(e,"merchantId")),merchantDetailResource.parse(getRouterParam(e,"resource")),uuid.parse(getRouterParam(e,"id")))});}
