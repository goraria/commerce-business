import type {AppEvent} from "@/types/auth";
import {actor,param,page,body} from "@/utils/controller";
import {formatRows} from "@/utils/formatter";
import {storeMemberInput,storeAccessQuery} from "@/schemas/membership";
import {getQuery} from "nitro/h3";
import {getStoreAccess as getStoreAccessServices,listStoreMembers as listStoreMembersServices,setStoreMember as setStoreMemberServices} from "@/services/store-membership";
export async function getStoreAccess(e:AppEvent){const p=storeAccessQuery.parse(getQuery(e));return Response.json({data:await getStoreAccessServices(actor(e),param(e,"merchantId"),param(e,"storeId"),p.permission)});}
export async function listStoreMembers(e:AppEvent){const r=await listStoreMembersServices(actor(e),param(e,"merchantId"),param(e,"storeId"),page(e));return Response.json({...r,data:formatRows(r.data)});}
export async function setStoreMember(e:AppEvent){return Response.json({data:await setStoreMemberServices(actor(e),param(e,"merchantId"),param(e,"storeId"),storeMemberInput.parse(await body(e)))});}
