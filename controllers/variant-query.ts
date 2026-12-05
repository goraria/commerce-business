import {uuid} from "@/schemas/commerce";
import {variantQuery} from "@/schemas/variant-query";
import {listVariant as listVariantServices} from "@/services/variant-query";
import type { Event } from "@/modules/utils/interface";
export async function actListVariant(e:Event){const q=variantQuery.parse(Object.fromEntries(new URL(e.req.url).searchParams));return e.json({data:await listVariantServices(e.get("actor")!,uuid.parse(e.req.param("merchantId")),q.ids)});}
