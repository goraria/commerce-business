import {getRouterParam} from "nitro/h3";
import {uuid,pageInput} from "@/schemas/commerce";
import {supplierInput,supplierEdit,purchaseInput,purchaseState,transferInput,procurementResource} from "@/schemas/procurement";
import {listProcurement as listProcurementServices,getProcurement as getProcurementServices,createSupplier as createSupplierServices,editSupplier as editSupplierServices,createPurchase as createPurchaseServices,transitionPurchase as transitionPurchaseServices,transferStock as transferStockServices} from "@/services/procurement";
import type {AppEvent} from "@/types/auth";
const merchant=(e:AppEvent)=>uuid.parse(getRouterParam(e,"merchantId"));
export async function listProcurement(e:AppEvent){return Response.json(await listProcurementServices(e.context.actor!,merchant(e),procurementResource.parse(getRouterParam(e,"resource")),pageInput.parse(Object.fromEntries(new URL(e.req.url).searchParams))));}
export async function getProcurement(e:AppEvent){return Response.json({data:await getProcurementServices(e.context.actor!,merchant(e),procurementResource.parse(getRouterParam(e,"resource")),uuid.parse(getRouterParam(e,"id")))});}
export async function createSupplier(e:AppEvent){return Response.json({data:await createSupplierServices(e.context.actor!,merchant(e),supplierInput.parse(await e.req.json()))},{status:201});}
export async function editSupplier(e:AppEvent){return Response.json({data:await editSupplierServices(e.context.actor!,merchant(e),uuid.parse(getRouterParam(e,"id")),supplierEdit.parse(await e.req.json()))});}
export async function createPurchase(e:AppEvent){return Response.json({data:await createPurchaseServices(e.context.actor!,merchant(e),purchaseInput.parse(await e.req.json()))},{status:201});}
export async function transitionPurchase(e:AppEvent){return Response.json({data:await transitionPurchaseServices(e.context.actor!,merchant(e),uuid.parse(getRouterParam(e,"id")),purchaseState.parse(await e.req.json()))});}
export async function transferStock(e:AppEvent){return Response.json({data:await transferStockServices(e.context.actor!,merchant(e),transferInput.parse(await e.req.json()))});}

