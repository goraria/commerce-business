import {getRouterParam} from "nitro/h3";
import {uuid} from "@/schemas/commerce";
import {variantQuery} from "@/schemas/variant-query";
import {listVariant as listVariantServices} from "@/services/variant-query";
import type {AppEvent} from "@/types/auth";
export async function listVariant(e:AppEvent){const q=variantQuery.parse(Object.fromEntries(new URL(e.req.url).searchParams));return Response.json({data:await listVariantServices(e.context.actor!,uuid.parse(getRouterParam(e,"merchantId")),q.ids)});}
