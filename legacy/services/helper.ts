import { sql, type SQL } from "drizzle-orm";
import { database, type Executor, type Transaction } from "@/database";
import { fail } from "@/lib/errors";
import type { Actor } from "@/types/auth";
import { createHash } from "node:crypto";
import {storeRoles} from "@/schemas/membership";
export { fail };
export async function rows<T = Record<string, any>>(
  query: SQL,
  tx: Executor = database,
): Promise<T[]> {
  return (await tx.execute(query)).rows as T[];
}
export function fingerprint(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
export async function checkMerchant(
  merchantId: string,
  tx: Executor,
  active = true,
) {
  const [m] = await rows(
    sql`SELECT * FROM commerce.organization WHERE id=${merchantId}::uuid FOR UPDATE`,
    tx,
  );
  if (!m || (active && m.status !== "active")) fail(404, "merchant_not_found");
  return m;
}
export async function checkMember(
  actor: Actor,
  merchantId: string,
  _allowed: string[],
  tx: Executor,
) {
  const m=await checkOrgMember(actor,merchantId,tx);
  if (!["owner", "admin"].includes(m.role))
    fail(403, "merchant_permission_denied");
  return m;
}
export async function checkOrgMember(actor:Actor,orgId:string,tx:Executor){
  await checkMerchant(orgId,tx);
  const [member]=await rows<{role:string}>(sql`SELECT om.role FROM commerce.member om JOIN commerce."user" u ON u.id=om.user_id WHERE om.organization_id=${orgId}::uuid AND om.user_id=${actor.id}::uuid AND u.status='active'`,tx);
  if(!member)fail(403,"org_membership_required");
  return member;
}
export function effectiveStoreRoles(allowed:readonly string[]){
  return Array.from(new Set(["manager",...allowed.filter(r=>(storeRoles as readonly string[]).includes(r)),...(allowed.includes("fulfillment")?["staff"]:[])]));
}
export function orgAccessPredicate(actor:Actor,org:SQL){
  return sql`EXISTS(SELECT 1 FROM commerce.member om JOIN commerce."user" au ON au.id=om.user_id AND au.status='active' WHERE om.organization_id=${org} AND om.user_id=${actor.id}::uuid AND om.role IN('owner','admin'))`;
}
export function storeAccessPredicate(actor:Actor,org:SQL,store:SQL,allowed:readonly string[]=[...storeRoles]){
  const roles=effectiveStoreRoles(allowed);
  return sql`(${orgAccessPredicate(actor,org)} OR EXISTS(SELECT 1 FROM commerce.member om JOIN commerce.team_member sm ON sm.organization_id=om.organization_id AND sm.user_id=om.user_id JOIN commerce.team bs ON bs.id=sm.team_id AND bs.organization_id=sm.organization_id AND bs.active JOIN commerce."user" au ON au.id=om.user_id AND au.status='active' WHERE om.organization_id=${org} AND om.user_id=${actor.id}::uuid AND om.role='member' AND sm.team_id=${store} AND sm.role IN(${sql.join(roles.map(r=>sql`${r}`),sql`,`)})))`;
}
export function assignedOrgAccessPredicate(actor:Actor,org:SQL,allowed:readonly string[]=[...storeRoles]){
  return sql`EXISTS(SELECT 1 FROM commerce.team scope_store WHERE scope_store.organization_id=${org} AND ${storeAccessPredicate(actor,org,sql`scope_store.id`,allowed)})`;
}
export async function checkStoreMember(actor:Actor,orgId:string,storeId:string,allowed:readonly string[],tx:Executor){
  const member=await checkOrgMember(actor,orgId,tx);
  const [store]=await rows<{id:string;active:boolean}>(sql`SELECT id,active FROM commerce.team WHERE id=${storeId}::uuid AND organization_id=${orgId}::uuid`,tx);
  if(!store)fail(404,"store_not_found");
  if(["owner","admin"].includes(member.role))return {orgRole:member.role,role:member.role,storeId};
  const [assignment]=await rows<{role:string}>(sql`SELECT role FROM commerce.team_member WHERE organization_id=${orgId}::uuid AND team_id=${storeId}::uuid AND user_id=${actor.id}::uuid`,tx);
  if(!store.active||!assignment||!effectiveStoreRoles(allowed).includes(assignment.role))fail(403,"store_permission_denied");
  return {orgRole:member.role,role:assignment.role,storeId};
}
export async function checkWarehouseAccess(actor:Actor,orgId:string,warehouseId:string,allowed:readonly string[],tx:Executor){
  const [warehouse]=await rows<{id:string;store_id:string;active:boolean}>(sql`SELECT id,store_id,active FROM commerce.warehouse WHERE id=${warehouseId}::uuid AND merchant_id=${orgId}::uuid`,tx);
  if(!warehouse)fail(404,"warehouse_not_found");
  await checkStoreMember(actor,orgId,warehouse.store_id,allowed,tx);
  return warehouse;
}
export async function memberRead<T>(actor:Actor,orgId:string,action:(tx:Transaction)=>Promise<T>){
  return database.transaction(async tx=>{await checkOrgMember(actor,orgId,tx);return action(tx);});
}
export async function syncTeamMemberCount(orgId:string,tx:Executor=database){
  await tx.execute(sql`UPDATE commerce.team t SET member_count=(SELECT count(*)::int FROM commerce.team_member tm WHERE tm.team_id=t.id) WHERE t.organization_id=${orgId}::uuid`);
}
export async function checkTeamExists(teamId:string,tx:Executor=database){
  const [team]=await rows<{id:string;organization_id:string;active:boolean}>(sql`SELECT id,organization_id,active FROM commerce.team WHERE id=${teamId}::uuid`,tx);
  if(!team)fail(404,"team_not_found");return team;
}
export async function checkOrganizationMemberExists(orgId:string,id:string,tx:Executor=database){
  const [member]=await rows<{id:string;user_id:string;role:string}>(sql`SELECT id,user_id,role FROM commerce.member WHERE id=${id}::uuid AND organization_id=${orgId}::uuid`,tx);
  if(!member)fail(404,"member_not_found");return member;
}
export async function checkInvitationExists(id:string,tx:Executor=database){
  const [invitation]=await rows<{id:string;organization_id:string;team_id:string|null;inviter_id:string;status:string;email:string}>(sql`SELECT id,organization_id,team_id,inviter_id,status,email FROM commerce.invitation WHERE id=${id}::uuid`,tx);
  if(!invitation)fail(404,"invitation_not_found");return invitation;
}
export async function catalogRead<T>(actor:Actor,orgId:string,roles:readonly string[],action:(tx:Transaction)=>Promise<T>){
  return memberRead(actor,orgId,async tx=>{const [r]=await rows(sql`SELECT 1 WHERE ${orgAccessPredicate(actor,sql`${orgId}::uuid`)} OR ${assignedOrgAccessPredicate(actor,sql`${orgId}::uuid`,roles)}`,tx);if(!r)fail(403,"store_permission_denied");return action(tx);});
}
export async function merchantWrite<T>(
  actor: Actor,
  merchantId: string,
  roles: string[],
  action: (tx: Transaction) => Promise<T>,
) {
  return database.transaction(async (tx) => {
    await checkMember(actor, merchantId, roles, tx);
    return action(tx);
  });
}
export async function checkStore(id: string, merchantId: string, tx: Executor) {
  const [s] = await rows(
    sql`SELECT * FROM commerce.team WHERE id=${id}::uuid AND organization_id=${merchantId}::uuid AND active`,
    tx,
  );
  if (!s) fail(404, "store_not_found");
  return s;
}
export async function checkCustomer(actor: Actor, tx: Executor) {
  const [c] = await rows(
    sql`INSERT INTO commerce.customer(user_id) VALUES(${actor.id}::uuid) ON CONFLICT(user_id) DO UPDATE SET user_id=EXCLUDED.user_id RETURNING *`,
    tx,
  );
  return c!;
}
export async function checkVariant(
  id: string,
  merchantId: string,
  tx: Executor,
  published = false,
) {
  const [v] = await rows(
    sql`SELECT v.*,p.title AS product_title,p.option_groups,p.kind,p.status AS product_status FROM commerce.variant v JOIN commerce.product p ON p.id=v.product_id WHERE v.id=${id}::uuid AND v.merchant_id=${merchantId}::uuid AND p.merchant_id=v.merchant_id FOR UPDATE OF v,p`,
    tx,
  );
  if (!v || (published && (!v.active || v.product_status !== "active")))
    fail(404, "variant_not_found");
  return v;
}
export async function checkOrder(id: string, tx: Executor) {
  const [o] = await rows(
    sql`SELECT * FROM commerce."order" WHERE id=${id}::uuid FOR UPDATE`,
    tx,
  );
  if (!o) fail(404, "order_not_found");
  return o;
}
export async function checkOrderRead(
  actor: Actor,
  o: Record<string, any>,
  tx: Executor,
) {
  const [c] = await rows(
    sql`SELECT user_id FROM commerce.customer WHERE id=${o.customer_id}::uuid`,
    tx,
  );
  if (c?.user_id !== actor.id)
    await checkStoreMember(
      actor,
      o.merchant_id,
      o.store_id,
      ["viewer", "catalog", "inventory", "fulfillment", "finance", "support"],
      tx,
    );
}
export async function emit(
  tx: Executor,
  merchantId: string,
  type: string,
  resourceId: string,
  payload: unknown = {},
) {
  await tx.execute(
    sql`INSERT INTO commerce.outbox(merchant_id,type,resource_id,payload) VALUES(${merchantId}::uuid,${type},${resourceId}::uuid,${JSON.stringify(payload)}::jsonb)`,
  );
}
export async function statusEvent(
  tx: Executor,
  orderId: string,
  status: string,
  actorId: string | null = null,
) {
  await tx.execute(
    sql`INSERT INTO commerce.status_event(order_id,status,actor_id) VALUES(${orderId}::uuid,${status},${actorId}::uuid)`,
  );
}
