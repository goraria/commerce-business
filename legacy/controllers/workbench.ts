import {getRouterParam} from "nitro/h3";
import {uuid,pageInput} from "@/schemas/commerce";
import {merchantDetailResource} from "@/schemas/merchant-detail";
import {listWorkbench as listWorkbenchServices} from "@/services/workbench";
import type {AppEvent} from "@/types/auth";
export async function listWorkbench(e:AppEvent){return Response.json(await listWorkbenchServices(e.context.actor!,uuid.parse(getRouterParam(e,"merchantId")),merchantDetailResource.parse(getRouterParam(e,"resource")),pageInput.parse(Object.fromEntries(new URL(e.req.url).searchParams))));}
