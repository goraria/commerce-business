import {uuid} from "@/schemas/commerce";
import {variantQuery} from "@/schemas/variant-query";
import {getVariantCost as getVariantCostServices} from "@/services/cost";
import type {ApiContext} from "@/types/auth";
export async function actGetVariantCost(e:ApiContext){const p=variantQuery.parse(Object.fromEntries(new URL(e.req.url).searchParams));return e.json({data:await getVariantCostServices(e.get("actor")!,uuid.parse(e.req.param("merchantId")),p.ids)});}
