import {uuid,scopedPageInput} from "@/schemas/commerce";
import {supplierInput,supplierEdit,purchaseInput,purchaseState,transferInput,procurementResource} from "@/schemas/procurement";
import {listProcurement as listProcurementServices,getProcurement as getProcurementServices,createSupplier as createSupplierServices,editSupplier as editSupplierServices,createPurchase as createPurchaseServices,transitionPurchase as transitionPurchaseServices,transferStock as transferStockServices} from "@/services/procurement";
import type {ApiContext} from "@/types/auth";
const merchant=(e:ApiContext)=>uuid.parse(e.req.param("merchantId"));
export async function actListProcurement(e:ApiContext){return e.json(await listProcurementServices(e.get("actor")!,merchant(e),procurementResource.parse(e.req.param("resource")),scopedPageInput.parse(Object.fromEntries(new URL(e.req.url).searchParams))));}
export async function actGetProcurement(e:ApiContext){return e.json({data:await getProcurementServices(e.get("actor")!,merchant(e),procurementResource.parse(e.req.param("resource")),uuid.parse(e.req.param("id")))});}
export async function actCreateSupplier(e:ApiContext){return e.json({data:await createSupplierServices(e.get("actor")!,merchant(e),supplierInput.parse(await e.req.json()))},{status:201});}
export async function actEditSupplier(e:ApiContext){return e.json({data:await editSupplierServices(e.get("actor")!,merchant(e),uuid.parse(e.req.param("id")),supplierEdit.parse(await e.req.json()))});}
export async function actCreatePurchase(e:ApiContext){return e.json({data:await createPurchaseServices(e.get("actor")!,merchant(e),purchaseInput.parse(await e.req.json()))},{status:201});}
export async function actTransitionPurchase(e:ApiContext){return e.json({data:await transitionPurchaseServices(e.get("actor")!,merchant(e),uuid.parse(e.req.param("id")),purchaseState.parse(await e.req.json()))});}
export async function actTransferStock(e:ApiContext){return e.json({data:await transferStockServices(e.get("actor")!,merchant(e),transferInput.parse(await e.req.json()))});}

