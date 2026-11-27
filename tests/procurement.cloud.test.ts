import {beforeAll,afterAll,it,expect} from "vitest";
import {sql} from "drizzle-orm";
import {database,pool} from "@/database";
import { rawRows } from "@/models/index"
import {merchant,authority,schemas as s,storeMembership} from "./authority.fixture";
import { rawCreateCategory } from "@/models/category"
import { rawCreateProduct, rawEditProduct } from "@/models/product"
import { rawCreateAttribute } from "@/models/attribute"
import { rawCreateVariant } from "@/models/variant"
import * as inventory from "@/services/inventory";
import * as procurement from "@/services/procurement";
import {getMerchantDetail} from "@/services/merchant-detail";
import {listWorkbench} from "@/services/workbench";
import {listVariant} from "@/services/variant-query";
import {getMerchantSummary} from "@/services/summary";
import {getVariantCost} from "@/services/cost";
import {listStudioResource} from "@/services/studio";
import * as storefront from "@/services/storefront";
import * as loyalty from "@/models/loyalty-program";
import * as cart from "@/models/cart";
import * as order from "@/models/order";

import * as p from "@/schemas/procurement";
import type {Actor} from "@/utils/interface";
const owner:Actor={id:crypto.randomUUID(),subject:"procurement-cloud-"+crypto.randomUUID(),application:"restaurant"};
const viewer:Actor={id:crypto.randomUUID(),subject:"procurement-cloud-"+crypto.randomUUID(),application:"restaurant"};
const outsider:Actor={id:crypto.randomUUID(),subject:"procurement-cloud-"+crypto.randomUUID(),application:"marketplace"};
let mid:string,otherMid:string,storeId:string,warehouseId:string,targetWarehouse:string,productId:string,variantId:string,supplierId:string,purchaseId:string,categoryId:string;
let loyaltyOrderId:string;
const loyaltyPaymentId=crypto.randomUUID();
const title="Procurement fixture "+crypto.randomUUID();
beforeAll(async()=>{authority.register(owner,viewer,outsider);
 for(const a of [owner,viewer,outsider])await database.execute(sql`INSERT INTO commerce."user"(id,external_user_id,email,name) VALUES(${a.id}::uuid,${a.subject},${a.id+"@example.invalid"},'Fixture')`);
 mid=String((await merchant.createMerchant(owner,s.merchantInput.parse({name:"Procurement fixture",currency:"VND"})))!.id);
 otherMid=String((await merchant.createMerchant(outsider,s.merchantInput.parse({name:"Retail fixture",currency:"VND"})))!.id);
 await merchant.setMember(owner,mid,{userId:viewer.id,role:"member"});
 storeId=String((await merchant.createStore(owner,mid,s.storeInput.parse({name:"Fixture store",code:"proc-"+crypto.randomUUID()})))!.id);
 await storeMembership.setStoreMember(owner,mid,storeId,{userId:viewer.id,role:"viewer"});
 warehouseId=String((await inventory.createWarehouse(owner,mid,{storeId,name:"Source"}))!.id);
 targetWarehouse=String((await inventory.createWarehouse(owner,mid,{storeId,name:"Target"}))!.id);
 categoryId=String((await rawCreateCategory(owner,mid,s.categoryInput.parse({name:"Fixture category",slug:"fixture-"+crypto.randomUUID()})))!.id);
 productId=String((await rawCreateProduct(owner,mid,s.productInput.parse({title,kind:"physical",categoryId})))!.id);
 await rawCreateAttribute(owner,mid,s.attributeInput.parse({code:"unit",name:"Stock unit",kind:"text"}));
 variantId=String((await rawCreateVariant(owner,mid,s.variantInput.parse({productId,title:"Fixture SKU",sku:"sku-"+crypto.randomUUID(),priceMinor:1000,attributes:{unit:"kg"}})))!.id);
 await rawEditProduct(owner,mid,productId,{version:1,status:"active"});
 await inventory.adjustStock(owner,mid,{warehouseId,variantId,quantity:10,reason:"Fixture opening",idempotencyKey:crypto.randomUUID()});
});
afterAll(async()=>{
 if(mid){await database.execute(sql`DELETE FROM commerce.purchase_item WHERE purchase_id IN(SELECT id FROM commerce.purchase WHERE merchant_id=${mid}::uuid)`);await database.execute(sql`DELETE FROM commerce.purchase WHERE merchant_id=${mid}::uuid`);await database.execute(sql`DELETE FROM commerce.supplier WHERE merchant_id=${mid}::uuid`);}
 for(const id of [mid,otherMid].filter(Boolean))await database.execute(sql`DELETE FROM commerce.merchant_profile WHERE id=${id}::uuid`);
 for(const a of [owner,viewer,outsider]){await database.execute(sql`DELETE FROM commerce.customer WHERE user_id=${a.id}::uuid`);await database.execute(sql`DELETE FROM commerce."user" WHERE id=${a.id}::uuid AND external_user_id=${a.subject}`);}
 await pool.end();
});
it("exposes restaurant catalog only when the public business filter is requested",async()=>{expect((await storefront.rawListProduct({business:"restaurant",query:title})).data).toHaveLength(1);expect((await storefront.rawListProduct({business:"retail",query:title})).data).toHaveLength(0);expect((await storefront.rawListProduct({query:title})).data).toHaveLength(1);expect((await storefront.rawGetStore(storeId,"restaurant")).id).toBe(storeId);await expect(storefront.rawGetStore(storeId,"retail")).rejects.toMatchObject({status:404});});
it("reads all workbench projections and keeps count/search filters identical",async()=>{
 for(const resource of ["store","category","product","variant","warehouse","promotion","tax"] as const)expect((await listWorkbench(owner,mid,resource,{limit:10,offset:0,q:""})).data).toBeInstanceOf(Array);
 expect(await listWorkbench(owner,mid,"product",{limit:10,offset:100,q:title})).toMatchObject({data:[],total:1});
 expect(await getMerchantDetail(owner,mid,"product",productId)).toMatchObject({id:productId});
 await expect(getMerchantDetail(outsider,mid,"product",productId)).rejects.toMatchObject({status:403});
});
it("resolves only requested scoped variants",async()=>{expect(await listVariant(owner,mid,[variantId,crypto.randomUUID()])).toEqual([expect.objectContaining({id:variantId})]);await expect(listVariant(outsider,mid,[variantId])).rejects.toMatchObject({status:403});});
it("creates suppliers without a second user/merchant/role model",async()=>{const r=await procurement.createSupplier(owner,mid,p.supplierInput.parse({name:"Supplier fixture",email:"supplier@example.invalid"}));supplierId=String(r!.id);expect((await procurement.listProcurement(owner,mid,"supplier",{limit:10,offset:0,q:"Supplier fixture"})).total).toBe(1);await expect(procurement.createSupplier(viewer,mid,p.supplierInput.parse({name:"Denied"}))).rejects.toMatchObject({status:403});});
it("derives procurement totals on the server and replays creation safely",async()=>{const input=p.purchaseInput.parse({supplierId,warehouseId,idempotencyKey:crypto.randomUUID(),items:[{variantId,quantity:3,unitCostMinor:250}]});const a=await procurement.createPurchase(owner,mid,input),b=await procurement.createPurchase(owner,mid,input);purchaseId=String(a!.id);expect(String(b!.id)).toBe(purchaseId);expect(Number(a!.total_minor)).toBe(750);await expect(procurement.createPurchase(owner,mid,{...input,items:[{variantId,quantity:4,unitCostMinor:250}]})).rejects.toMatchObject({status:409});});
it("does not receive an unsent purchase or let a viewer move stock",async()=>{await expect(procurement.transitionPurchase(owner,mid,purchaseId,{version:1,status:"received"})).rejects.toMatchObject({status:409});await expect(procurement.transferStock(viewer,mid,{fromWarehouseId:warehouseId,toWarehouseId:targetWarehouse,variantId,quantity:1,reason:"Denied",idempotencyKey:crypto.randomUUID()})).rejects.toMatchObject({status:403});});
it("receives a purchase once across concurrent replay and records one immutable movement",async()=>{await procurement.transitionPurchase(owner,mid,purchaseId,{version:1,status:"sent"});await Promise.all([procurement.transitionPurchase(owner,mid,purchaseId,{version:2,status:"received"}),procurement.transitionPurchase(owner,mid,purchaseId,{version:2,status:"received"})]);const [b]=await rawRows(sql`SELECT on_hand FROM commerce.balance WHERE warehouse_id=${warehouseId}::uuid AND variant_id=${variantId}::uuid`);expect(b!.on_hand).toBe(13);const [n]=await rawRows(sql`SELECT count(*)::int n FROM commerce.movement WHERE merchant_id=${mid}::uuid AND command_key LIKE ${"purchase:"+purchaseId+":%"}`);expect(n!.n).toBe(1);await expect(procurement.transitionPurchase(owner,mid,purchaseId,{version:3,status:"cancelled"})).rejects.toMatchObject({status:409});});
it("transfers stock atomically, preserves totals and rejects replay with changed quantities",async()=>{const input=p.transferInput.parse({fromWarehouseId:warehouseId,toWarehouseId:targetWarehouse,variantId,quantity:5,reason:"Move fixture",idempotencyKey:crypto.randomUUID()});await Promise.all([procurement.transferStock(owner,mid,input),procurement.transferStock(owner,mid,input)]);const balances=await rawRows(sql`SELECT warehouse_id,on_hand FROM commerce.balance WHERE variant_id=${variantId}::uuid ORDER BY warehouse_id`);expect(balances.reduce((sum,r)=>sum+r.on_hand,0)).toBe(13);expect(balances.find(b=>b.warehouse_id===targetWarehouse)!.on_hand).toBe(5);await expect(procurement.transferStock(owner,mid,{...input,quantity:6})).rejects.toMatchObject({status:409});});
it("does not permit cross-merchant warehouses or overdraw available stock",async()=>{await expect(procurement.transferStock(owner,mid,{fromWarehouseId:warehouseId,toWarehouseId:crypto.randomUUID(),variantId,quantity:1,reason:"Wrong warehouse",idempotencyKey:crypto.randomUUID()})).rejects.toMatchObject({status:404});await expect(procurement.transferStock(owner,mid,{fromWarehouseId:warehouseId,toWarehouseId:targetWarehouse,variantId,quantity:1000,reason:"Overdraw",idempotencyKey:crypto.randomUUID()})).rejects.toMatchObject({status:409});const [b]=await rawRows(sql`SELECT sum(on_hand)::int n FROM commerce.balance WHERE variant_id=${variantId}::uuid`);expect(b!.n).toBe(13);});
it("reports factual financial summaries only to authorized merchant roles",async()=>{expect(await getMerchantSummary(owner,mid)).toMatchObject({orders:0,customers:0,paidMinor:0,refundedMinor:0,currency:"VND",days:[]});await expect(getMerchantSummary(viewer,mid)).rejects.toMatchObject({status:403});});
it("reads costs from received purchases with an explicit matching stock unit",async()=>{expect(await getVariantCost(owner,mid,[variantId,crypto.randomUUID()])).toEqual([expect.objectContaining({id:variantId,unit:"kg",unitCostMinor:expect.anything(),currency:"VND"})]);expect(Number((await getVariantCost(owner,mid,[variantId]))[0]!.unitCostMinor)).toBe(250);await expect(getVariantCost(viewer,mid,[variantId])).rejects.toMatchObject({status:403});});
it("applies an optional selected merchant to both studio rows and counts",async()=>{expect((await listStudioResource(owner,"product",{merchantId:mid,limit:10,offset:0,q:title})).pagination.total).toBe(1);expect(await listStudioResource(owner,"product",{merchantId:otherMid,limit:10,offset:0,q:title})).toMatchObject({data:[],pagination:{total:0}});});
it("does not turn an empty published collection into the entire public catalog",async()=>{expect((await storefront.rawListProduct({business:"restaurant",ids:"",query:title})).data).toHaveLength(0);expect((await storefront.rawListProduct({business:"restaurant",ids:productId,query:title})).data).toHaveLength(1);expect((await storefront.rawListProduct({business:"restaurant",ids:crypto.randomUUID(),query:title})).data).toHaveLength(0);});
it("configures loyalty without accepting customer supplied points",async()=>{await expect(loyalty.rawSaveLoyaltyProgram(viewer,mid,{name:"Denied",spendMinorPerPoint:100,rewardPoints:5,rewardLabel:"Drink",active:true})).rejects.toMatchObject({status:403});expect(await loyalty.rawSaveLoyaltyProgram(owner,mid,{name:"Fixture loyalty",spendMinorPerPoint:100,rewardPoints:5,rewardLabel:"Drink",active:true})).toMatchObject({version:1});});
it("derives earned loyalty points from a captured order",async()=>{const current=await cart.rawCreateCart(owner,mid,{storeId});await cart.rawSetCartItem(owner,String(current!.id),{version:1,variantId,quantity:1,choices:{}});const q=await cart.rawQuoteCart(owner,{cartId:String(current!.id),addressId:null,delivery:"pickup"});const o=await order.rawCheckout(owner,{cartId:String(current!.id),addressId:null,delivery:"pickup",version:q.version,expectedTotalMinor:q.totalMinor,idempotencyKey:crypto.randomUUID(),note:null});loyaltyOrderId=String(o!.id);expect(await loyalty.rawGetMyLoyalty(owner,mid)).toMatchObject({balance:0,earned:0});await order.rawConfirmPayment(loyaltyOrderId,{externalId:loyaltyPaymentId,eventId:crypto.randomUUID(),amountMinor:1000,currency:"VND"});expect(await loyalty.rawGetMyLoyalty(owner,mid)).toMatchObject({earned:10,spent:0,balance:10});expect(await loyalty.rawGetMyLoyalty(viewer,mid)).toMatchObject({earned:0,balance:0,rewards:[]});});
it("redeems once across retries and refuses overspending points",async()=>{const key=crypto.randomUUID(),[a,b]=await Promise.all([loyalty.rawRedeemLoyalty(owner,mid,key),loyalty.rawRedeemLoyalty(owner,mid,key)]);expect(a!.id).toBe(b!.id);expect(await loyalty.rawGetMyLoyalty(owner,mid)).toMatchObject({balance:5,spent:5});await expect(loyalty.rawRedeemLoyalty(viewer,mid,crypto.randomUUID())).rejects.toMatchObject({status:409});await expect(loyalty.rawSaveLoyaltyProgram(owner,mid,{version:1,name:"Fixture loyalty",spendMinorPerPoint:50,rewardPoints:5,rewardLabel:"Drink",active:true})).rejects.toMatchObject({status:409});});
it("reverses earned points after refund and cancels pending rewards without minting points",async()=>{await order.rawSettlePaymentRefund(loyaltyOrderId,{externalId:loyaltyPaymentId,eventId:crypto.randomUUID(),amountMinor:1000,currency:"VND"});expect(await loyalty.rawGetMyLoyalty(owner,mid)).toMatchObject({earned:0,spent:5,balance:-5});const result=await loyalty.rawGetMyLoyalty(owner,mid),reward=result.rewards[0]!;await loyalty.rawFulfillLoyalty(owner,mid,String(reward.id),{version:1,status:"cancelled"});expect(await loyalty.rawGetMyLoyalty(owner,mid)).toMatchObject({balance:0,spent:0});await expect(loyalty.rawFulfillLoyalty(owner,mid,String(reward.id),{version:1,status:"fulfilled"})).rejects.toMatchObject({status:409});});
it("checks out a pickup storefront cart without a delivery address and replays the same command",async()=>{await storefront.rawAddItem(owner,{listingVariantId:variantId,storeId,quantity:1});const quoted=await storefront.rawQuote(owner,null,"pickup");expect(quoted.shippingMinor).toBe(0);const payload={delivery:"pickup",version:quoted.version,expectedTotalMinor:quoted.totalMinor,idempotencyKey:crypto.randomUUID()};const a=await storefront.rawCheckout(owner,payload),b=await storefront.rawCheckout(owner,payload);expect(a.id).toBe(b.id);const [saved]=await rawRows(sql`SELECT address,shipping_minor,total_minor FROM commerce."order" WHERE id=${a.id}::uuid`);expect(Number(saved!.shipping_minor)).toBe(0);expect(saved!.address).toMatchObject({});expect(Number(saved!.total_minor)).toBe(quoted.totalMinor);});

