import {uuid} from "@/schemas/commerce";
import {merchantDetailResource} from "@/schemas/merchant-detail";
import {getMerchantDetail as getMerchantDetailServices} from "@/services/merchant-detail";
import type { Event } from "@/modules/utils/interface";
export async function actGetMerchantDetail(e:Event){return e.json({data:await getMerchantDetailServices(e.get("actor")!,uuid.parse(e.req.param("merchantId")),merchantDetailResource.parse(e.req.param("resource")),uuid.parse(e.req.param("id")))});}
