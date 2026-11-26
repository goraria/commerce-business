import {beforeAll,afterAll,it,expect} from "vitest";
import {sql} from "drizzle-orm";
import {database,pool} from "@/database";
import {rows,checkStoreMember} from "@/services/helper";
import * as org from "@/services/merchant";
import * as membership from "@/services/store-membership";
import * as inventory from "@/services/inventory";
import * as catalog from "@/services/catalog";
import * as cart from "@/services/cart";
import * as order from "@/services/order";
import * as fulfillment from "@/services/fulfillment";
import * as procurement from "@/services/procurement";
import {listStudioResource} from "@/services/studio";
import {listWorkbench} from "@/services/workbench";
import {getMerchantDetail} from "@/services/merchant-detail";
import * as s from "@/schemas/commerce";
import type {Actor} from "@/types/auth";
const actors=Array.from({length:7},()=>({id:crypto.randomUUID(),subject:"membership-cloud-"+crypto.randomUUID(),application:"restaurant"} satisfies Actor));
const [owner,admin,manager,staff,orphan,finance,outsider]=actors as [Actor,Actor,Actor,Actor,Actor,Actor,Actor];
const page=s.pageInput.parse({limit:100});
let mid:string,otherMid:string,a:string,b:string,foreign:string,wa:string,wb:string,product:string,variant:string,oa:string,ob:string,supplier:string,purchaseB:string;
async function makeOrder(storeId:string){const c=await cart.createCart(outsider,mid,{storeId});await cart.setCartItem(outsider,String(c!.id),{version:1,variantId:variant,quantity:1,choices:{}});const q=await cart.quoteCart(outsider,{cartId:String(c!.id),addressId:null,delivery:"pickup"});const result=await order.checkout(outsider,{cartId:String(c!.id),addressId:null,delivery:"pickup",version:q.version,expectedTotalMinor:q.totalMinor,idempotencyKey:crypto.randomUUID(),note:null});await order.confirmPayment(String(result!.id),{externalId:crypto.randomUUID(),eventId:crypto.randomUUID(),amountMinor:q.totalMinor,currency:"VND"});return String(result!.id);}
beforeAll(async()=>{
 for(const u of actors)await database.execute(sql`INSERT INTO commerce."user"(id,external_user_id,email,name) VALUES(${u.id}::uuid,${u.subject},${u.id+"@example.invalid"},'Membership fixture')`);
 mid=String((await org.createMerchant(owner,{name:"Membership fixture",currency:"VND"}))!.id);
 otherMid=String((await org.createMerchant(outsider,{name:"Other org",currency:"VND"}))!.id);
 for(const u of [admin,manager,staff,orphan,finance])await org.setMember(owner,mid,{userId:u.id,role:u===admin?"admin":"member"});
 a=String((await org.createStore(owner,mid,s.storeInput.parse({name:"Branch A",code:"a"})))!.id);
 b=String((await org.createStore(owner,mid,s.storeInput.parse({name:"Branch B",code:"b"})))!.id);
 foreign=String((await org.createStore(outsider,otherMid,s.storeInput.parse({name:"Foreign branch",code:"foreign"})))!.id);
 await membership.setStoreMember(owner,mid,a,{userId:manager.id,role:"manager"});
 await membership.setStoreMember(owner,mid,a,{userId:staff.id,role:"staff"});
 await membership.setStoreMember(owner,mid,b,{userId:staff.id,role:"viewer"});
 await membership.setStoreMember(owner,mid,a,{userId:finance.id,role:"finance"});
 wa=String((await inventory.createWarehouse(owner,mid,{storeId:a,name:"A stock"}))!.id);
 wb=String((await inventory.createWarehouse(owner,mid,{storeId:b,name:"B stock"}))!.id);
 product=String((await catalog.createProduct(owner,mid,s.productInput.parse({title:"Fixture product",kind:"physical"})))!.id);
 variant=String((await catalog.createVariant(owner,mid,s.variantInput.parse({productId:product,sku:"membership-"+crypto.randomUUID(),title:"Fixture SKU",priceMinor:1000})))!.id);
 await catalog.editProduct(owner,mid,product,{version:1,status:"active"});
 for(const warehouseId of [wa,wb])await inventory.adjustStock(owner,mid,{warehouseId,variantId:variant,quantity:20,reason:"Fixture",idempotencyKey:crypto.randomUUID()});
 oa=await makeOrder(a);ob=await makeOrder(b);
 supplier=String((await procurement.createSupplier(owner,mid,{name:"Fixture supplier",contact:"",email:null,phone:null,address:"",active:true}))!.id);
 purchaseB=String((await procurement.createPurchase(owner,mid,{supplierId:supplier,warehouseId:wb,note:"",idempotencyKey:crypto.randomUUID(),items:[{variantId:variant,quantity:1,unitCostMinor:100}]}))!.id);
});
afterAll(async()=>{try{for(const id of [mid,otherMid].filter(Boolean)){await database.execute(sql`DELETE FROM commerce.purchase_item WHERE purchase_id IN(SELECT id FROM commerce.purchase WHERE merchant_id=${id}::uuid)`);await database.execute(sql`DELETE FROM commerce.purchase WHERE merchant_id=${id}::uuid`);await database.execute(sql`DELETE FROM commerce.supplier WHERE merchant_id=${id}::uuid`);await database.execute(sql`DELETE FROM commerce.organization WHERE id=${id}::uuid AND owner_user_id IN(${owner.id}::uuid,${outsider.id}::uuid)`);}for(const u of actors){await database.execute(sql`DELETE FROM commerce.customer WHERE user_id=${u.id}::uuid`);await database.execute(sql`DELETE FROM commerce."user" WHERE id=${u.id}::uuid AND external_user_id=${u.subject}`);}}finally{await pool.end();}});
it("lets org owner/admin switch and edit every branch without store assignments",async()=>{const [count]=await rows(sql`SELECT count(*)::int n FROM commerce.team_member WHERE user_id IN(${owner.id}::uuid,${admin.id}::uuid)`);expect(count!.n).toBe(0);for(const u of [owner,admin]){expect((await org.listStore(u,mid,page)).map(s=>s.id).sort()).toEqual([a,b].sort());await org.editStore(u,mid,b,s.storeInput.parse({name:"Branch B",code:"b"}));await inventory.adjustStock(u,mid,{warehouseId:wb,variantId:variant,quantity:1,reason:"Org authority",idempotencyKey:crypto.randomUUID()});}});
it("does not grant branch access to an unassigned org member",async()=>{expect(await org.listStore(orphan,mid,page)).toEqual([]);expect((await listStudioResource(orphan,"order",page)).data).toEqual([]);await expect(membership.getStoreAccess(orphan,mid,a,"read")).rejects.toMatchObject({status:403});await expect(order.getOrder(orphan,oa)).rejects.toMatchObject({status:403});await expect(inventory.adjustStock(orphan,mid,{warehouseId:wa,variantId:variant,quantity:1,reason:"Denied",idempotencyKey:crypto.randomUUID()})).rejects.toMatchObject({status:403});});
it("filters branch lists, workbench, stock and movement for the assigned manager",async()=>{expect((await org.listStore(manager,mid,page)).map(s=>s.id)).toEqual([a]);expect((await listWorkbench(manager,mid,"store",page)).data.map(s=>s.id)).toEqual([a]);expect((await inventory.listWarehouse(manager,mid,page)).map(w=>w.id)).toEqual([wa]);expect((await inventory.listInventory(manager,mid,page)).map(r=>r.warehouse_id)).toEqual([wa]);expect((await inventory.listMovement(manager,mid,page)).every(r=>r.warehouse_id===wa)).toBe(true);await expect(getMerchantDetail(manager,mid,"warehouse",wb)).rejects.toMatchObject({status:403});});
it("isolates order detail, list, counts and customer aggregates across branches",async()=>{expect((await order.listMerchantOrder(manager,mid,page)).map(o=>o.id)).toEqual([oa]);await expect(order.getOrder(manager,ob)).rejects.toMatchObject({status:403});const list=await listStudioResource(manager,"order",{...page,offset:100});expect(list).toMatchObject({data:[],pagination:{total:1}});const customers=await listStudioResource(manager,"customer",page);expect(customers.data).toHaveLength(1);expect(customers.data[0]!.itemCount).toBe(1);});
it("supports different roles for the same user in two branches",async()=>{expect(await membership.getStoreAccess(staff,mid,a,"fulfillment")).toMatchObject({role:"staff"});expect(await membership.getStoreAccess(staff,mid,b,"read")).toMatchObject({role:"viewer"});await expect(membership.getStoreAccess(staff,mid,b,"fulfillment")).rejects.toMatchObject({status:403});await expect(membership.getStoreAccess(staff,mid,a,"finance")).rejects.toMatchObject({status:403});});
it("allows fulfillment at the assigned branch and rejects another branch before writes",async()=>{const pa=await order.getOrder(owner,oa),pb=await order.getOrder(owner,ob);const first=await fulfillment.createFulfillment(staff,oa,{items:[{itemId:String(pa.items[0]!.id),quantity:1}],carrier:null,trackingCode:null});expect(first).toBeDefined();await expect(fulfillment.createFulfillment(manager,ob,{items:[{itemId:String(pb.items[0]!.id),quantity:1}],carrier:null,trackingCode:null})).rejects.toMatchObject({status:403});});
it("checks BOTH branches before stock transfer",async()=>{await expect(procurement.transferStock(manager,mid,{fromWarehouseId:wa,toWarehouseId:wb,variantId:variant,quantity:1,reason:"Cross-branch denied",idempotencyKey:crypto.randomUUID()})).rejects.toMatchObject({status:403});await expect(inventory.adjustStock(manager,mid,{warehouseId:wb,variantId:variant,quantity:1,reason:"Denied",idempotencyKey:crypto.randomUUID()})).rejects.toMatchObject({status:403});});
it("scopes procurement detail, page counts and receipt transitions to its warehouse branch",async()=>{expect(await procurement.listProcurement(manager,mid,"purchase",page)).toMatchObject({data:[],total:0});await expect(procurement.getProcurement(manager,mid,"purchase",purchaseB)).rejects.toMatchObject({status:403});await expect(procurement.transitionPurchase(manager,mid,purchaseB,{version:1,status:"sent"})).rejects.toMatchObject({status:403});});
it("lets branch managers assign ordinary members without escalating themselves",async()=>{await membership.setStoreMember(manager,mid,a,{userId:orphan.id,role:"staff"});expect(await membership.getStoreAccess(orphan,mid,a,"read")).toMatchObject({role:"staff"});await expect(membership.setStoreMember(manager,mid,b,{userId:orphan.id,role:"staff"})).rejects.toMatchObject({status:403});await expect(membership.setStoreMember(manager,mid,a,{userId:manager.id,role:"manager"})).rejects.toMatchObject({status:403});await expect(membership.setStoreMember(manager,mid,a,{userId:staff.id,role:"manager"})).rejects.toMatchObject({status:403});await expect(org.setMember(manager,mid,{userId:orphan.id,role:"admin"})).rejects.toMatchObject({status:403});});
it("prevents cross-org assignments at API and foreign-key boundaries",async()=>{await expect(membership.setStoreMember(owner,mid,foreign,{userId:staff.id,role:"staff"})).rejects.toMatchObject({status:404});await expect(membership.setStoreMember(owner,mid,a,{userId:outsider.id,role:"staff"})).rejects.toMatchObject({status:404});await expect(database.execute(sql`INSERT INTO commerce.team_member(organization_id,team_id,user_id,role) VALUES(${mid}::uuid,${foreign}::uuid,${staff.id}::uuid,'staff')`)).rejects.toBeDefined();});
it("does not let an org admin create or remove another org admin",async()=>{await expect(org.setMember(admin,mid,{userId:manager.id,role:"admin"})).rejects.toMatchObject({status:403});await expect(org.setMember(admin,mid,{userId:owner.id,role:null})).rejects.toMatchObject({status:409});});
it("does not auto-assign members when an org admin creates another branch",async()=>{const branch=await org.createStore(admin,mid,s.storeInput.parse({name:"New branch",code:"new"}));expect((await org.listStore(owner,mid,page)).map(s=>s.id)).toContain(branch!.id);expect((await org.listStore(manager,mid,page)).map(s=>s.id)).not.toContain(branch!.id);});
it("revokes a branch assignment immediately while preserving the user and org membership",async()=>{await membership.setStoreMember(owner,mid,a,{userId:manager.id,role:null});await expect(order.getOrder(manager,oa)).rejects.toMatchObject({status:403});const [r]=await rows(sql`SELECT u.id,om.role FROM commerce."user" u JOIN commerce.member om ON om.user_id=u.id WHERE u.id=${manager.id}::uuid AND om.organization_id=${mid}::uuid`);expect(r).toMatchObject({id:manager.id,role:"member"});});
it("cascades all branch assignments on org removal and does not restore them on rejoin",async()=>{await org.setMember(owner,mid,{userId:staff.id,role:null});expect(await rows(sql`SELECT team_id FROM commerce.team_member WHERE user_id=${staff.id}::uuid`)).toEqual([]);await org.setMember(owner,mid,{userId:staff.id,role:"member"});expect(await org.listStore(staff,mid,page)).toEqual([]);});

it("keeps one user with manager authority at A and staff authority at B", async () => {
  await membership.setStoreMember(owner, mid, a, { userId: staff.id, role: "manager" });
  await membership.setStoreMember(owner, mid, b, { userId: staff.id, role: "staff" });
  expect(await membership.getStoreAccess(staff, mid, a, "manage")).toMatchObject({ orgRole: "member", role: "manager" });
  expect(await membership.getStoreAccess(staff, mid, b, "fulfillment")).toMatchObject({ orgRole: "member", role: "staff" });
  await expect(membership.getStoreAccess(staff, mid, b, "manage")).rejects.toMatchObject({ status: 403 });
  await expect(membership.getStoreAccess(staff, mid, b, "inventory")).rejects.toMatchObject({ status: 403 });
  const [count] = await rows(sql`SELECT count(*)::int n FROM commerce."user" WHERE id=${staff.id}::uuid`);
  expect(count!.n).toBe(1);
});

it("scopes member search and counts even beyond the final page", async () => {
  const result = await membership.listStoreMembers(staff, mid, a, s.pageInput.parse({ q: finance.id, offset: 100 }));
  expect(result).toMatchObject({ data: [], pagination: { total: 1, offset: 100, hasMore: false } });
  const first = await membership.listStoreMembers(staff, mid, a, s.pageInput.parse({ q: finance.id }));
  expect(first.data.map(row => row.user_id)).toEqual([finance.id]);
  await expect(membership.listStoreMembers(staff, mid, b, page)).rejects.toMatchObject({ status: 403 });
});

it("removes redundant branch assignments on promotion and restores none on demotion", async () => {
  await org.setMember(owner, mid, { userId: staff.id, role: "admin" });
  expect(await rows(sql`SELECT team_id FROM commerce.team_member WHERE organization_id=${mid}::uuid AND user_id=${staff.id}::uuid`)).toEqual([]);
  expect(await membership.getStoreAccess(staff, mid, b, "manage")).toMatchObject({ orgRole: "admin", role: "admin" });
  await org.setMember(owner, mid, { userId: staff.id, role: "member" });
  expect(await org.listStore(staff, mid, page)).toEqual([]);
  await expect(membership.getStoreAccess(staff, mid, a, "read")).rejects.toMatchObject({ status: 403 });
});

it("rechecks assignment before returning an idempotent stock replay after revocation", async () => {
  await membership.setStoreMember(owner, mid, a, { userId: finance.id, role: "inventory" });
  const adjustment = { warehouseId: wa, variantId: variant, quantity: 1, reason: "Replay fixture", idempotencyKey: crypto.randomUUID() };
  await inventory.adjustStock(finance, mid, adjustment);
  await membership.setStoreMember(owner, mid, a, { userId: finance.id, role: null });
  await expect(inventory.adjustStock(finance, mid, adjustment)).rejects.toMatchObject({ status: 403 });
  const [count] = await rows(sql`SELECT count(*)::int n FROM commerce.movement WHERE merchant_id=${mid}::uuid AND command_key=${adjustment.idempotencyKey}`);
  expect(count!.n).toBe(1);
});
