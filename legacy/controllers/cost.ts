import {getRouterParam} from "nitro/h3";
import {uuid} from "@/schemas/commerce";
import {variantQuery} from "@/schemas/variant-query";
import {getVariantCost as getVariantCostServices} from "@/services/cost";
import type {AppEvent} from "@/types/auth";
export async function getVariantCost(e:AppEvent){const p=variantQuery.parse(Object.fromEntries(new URL(e.req.url).searchParams));return Response.json({data:await getVariantCostServices(e.context.actor!,uuid.parse(getRouterParam(e,"merchantId")),p.ids)});}
