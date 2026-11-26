import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ staff: vi.fn(), deliver: vi.fn() }));
vi.mock("@/services/outbox-transport", () => ({ getStaffRecipients: state.staff, deliverOutbox: state.deliver }));
import { pool } from "@/database";
import { rawDispatchOutbox } from "@/services/outbox";
const merchant = crypto.randomUUID(), organization = crypto.randomUUID(), user = crypto.randomUUID();
const customer = crypto.randomUUID(), reward = crypto.randomUUID(), product = crypto.randomUUID();
const staff = { subject: crypto.randomUUID(), name: "Staff fixture", email: "staff@fixture.invalid" };
const buyer = { subject: crypto.randomUUID(), name: "Buyer fixture", email: user + "@fixture.invalid" };
const notificationEvent = crypto.randomUUID(), productEvent = crypto.randomUUID();
beforeAll(async () => {
  await pool.query('INSERT INTO commerce."user"(id,external_user_id,email,name) VALUES($1,$2,$3,$4)', [user,buyer.subject,buyer.email,buyer.name]);
  await pool.query("INSERT INTO commerce.merchant_profile(id,sso_organization_id,name,currency,business_kind) VALUES($1,$2,'Outbox fixture','VND','retail')", [merchant,organization]);
  await pool.query("INSERT INTO commerce.customer(id,user_id) VALUES($1,$2)",[customer,user]);
  await pool.query("INSERT INTO commerce.loyalty_reward(id,merchant_id,customer_id,points,label,command_key) VALUES($1,$2,$3,1,'Fixture','readiness')",[reward,merchant,customer]);
  await pool.query("INSERT INTO commerce.product(id,merchant_id,title,description,kind,status) VALUES($1,$2,'Fixture product','Only public description','physical','active')",[product,merchant]);
  await pool.query("INSERT INTO commerce.outbox(id,merchant_id,type,resource_id,created_at) VALUES($1,$2,'commerce.loyalty.redeemed',$3,'2026-01-01'),($4,$2,'commerce.product.changed',$5,'2026-01-02')",[notificationEvent,merchant,reward,productEvent,product]);
});
beforeEach(() => {
  state.staff.mockReset().mockResolvedValue([staff]);
  state.deliver.mockReset().mockResolvedValue(undefined);
});
afterAll(async () => {
  await pool.query("DELETE FROM commerce.merchant_profile WHERE id=$1",[merchant]);
  await pool.query("DELETE FROM commerce.customer WHERE id=$1",[customer]);
  await pool.query('DELETE FROM commerce."user" WHERE id=$1',[user]);
  await pool.end();
});
it("stages customer and authorized staff notifications atomically and does not index a loyalty event", async () => {
  const result=await rawDispatchOutbox(merchant);
  expect(result).toMatchObject({staged:2,delivered:2,failed:0});
  const {rows}=await pool.query("SELECT target,destination_key,payload FROM commerce.outbox_delivery WHERE event_id=$1 ORDER BY destination_key",[notificationEvent]);
  expect(rows).toHaveLength(2);
  expect(rows.map(row=>row.destination_key).sort()).toEqual([staff.subject,buyer.subject].sort());
  expect(rows.every(row=>row.target==='notify'&&row.payload.channels.length===0)).toBe(true);
  expect(state.staff).toHaveBeenCalledWith("marketplace",organization,null,"loyalty");
});
it("indexes only public active products and leaves out customer/provider metadata", async () => {
  expect(await rawDispatchOutbox(merchant)).toMatchObject({failed:0,delivered:2});
  const {rows}=await pool.query("SELECT payload FROM commerce.outbox_delivery WHERE event_id=$1 AND target='discovery'",[productEvent]);
  expect(rows[0].payload).toMatchObject({resourceType:'product',resourceId:product,revision:1,operation:'upsert',document:{visibility:'public'}});
  expect(JSON.stringify(rows[0].payload)).not.toMatch(/customer|email|token|secret/);
  expect(await rawDispatchOutbox(merchant)).toMatchObject({staged:0,delivered:0,failed:0,more:false});
});
it("persists a failed delivery and retries the same immutable idempotency key", async () => {
  const event=crypto.randomUUID();
  await pool.query("INSERT INTO commerce.outbox(id,merchant_id,type,resource_id) VALUES($1,$2,'commerce.loyalty.redeemed',$3)",[event,merchant,reward]);
  state.deliver.mockRejectedValue(new Error('fixture downstream unavailable'));
  expect(await rawDispatchOutbox(merchant)).toMatchObject({failed:2,delivered:0});
  const before=await pool.query("SELECT id,payload,delivered_at,attempts FROM commerce.outbox_delivery WHERE event_id=$1 ORDER BY id",[event]);
  expect(before.rows.every(row=>row.delivered_at===null&&row.attempts===1)).toBe(true);
  await pool.query("UPDATE commerce.outbox_delivery SET available_at=now() WHERE event_id=$1",[event]);
  state.deliver.mockResolvedValue(undefined);
  expect(await rawDispatchOutbox(merchant)).toMatchObject({failed:0,delivered:2});
  const after=await pool.query("SELECT id,payload,delivered_at,attempts FROM commerce.outbox_delivery WHERE event_id=$1 ORDER BY id",[event]);
  expect(after.rows.map(row=>({id:row.id,payload:row.payload}))).toEqual(before.rows.map(row=>({id:row.id,payload:row.payload})));
  expect(after.rows.every(row=>row.delivered_at!==null&&row.attempts===2)).toBe(true);
});
it("sends a monotonic tombstone when a previously published product is archived", async () => {
  const event=crypto.randomUUID();
  await pool.query("UPDATE commerce.product SET status='archived',version=version+1 WHERE id=$1",[product]);
  await pool.query("INSERT INTO commerce.outbox(id,merchant_id,type,resource_id) VALUES($1,$2,'commerce.product.changed',$3)",[event,merchant,product]);
  expect(await rawDispatchOutbox(merchant)).toMatchObject({failed:0});
  const {rows}=await pool.query("SELECT payload FROM commerce.outbox_delivery WHERE event_id=$1 AND target='discovery'",[event]);
  expect(rows[0].payload).toEqual({id:event,resourceType:'product',resourceId:product,revision:2,operation:'delete'});
});
it("keeps Notify staging retryable on SSO failure while Discovery makes progress", async () => {
  const event=crypto.randomUUID();
  await pool.query("INSERT INTO commerce.outbox(id,merchant_id,type,resource_id) VALUES($1,$2,'commerce.product.changed',$3)",[event,merchant,product]);
  state.staff.mockRejectedValue(new Error('fixture SSO unavailable'));
  expect(await rawDispatchOutbox(merchant)).toMatchObject({failed:1,delivered:1});
  const {rows}=await pool.query("SELECT acknowledged_at FROM commerce.event_delivery WHERE consumer='integration:notify' AND event_id=$1",[event]);
  expect(rows[0].acknowledged_at).toBeNull();
  await pool.query("UPDATE commerce.event_delivery SET lease_until=now()-interval '1 second' WHERE event_id=$1",[event]);
  state.staff.mockResolvedValue([staff]);
  expect(await rawDispatchOutbox(merchant)).toMatchObject({failed:0,delivered:1});
});
it("defers a failed source event so it does not starve the next event", async () => {
  const first=crypto.randomUUID(),second=crypto.randomUUID();
  await pool.query("INSERT INTO commerce.outbox(id,merchant_id,type,resource_id,created_at) VALUES($1,$2,'commerce.product.changed',$3,'2026-02-01'),($4,$2,'commerce.product.changed',$3,'2026-02-02')",[first,merchant,product,second]);
  state.staff.mockRejectedValueOnce(new Error('fixture SSO outage'));
  expect(await rawDispatchOutbox(merchant)).toMatchObject({failed:1});
  expect(await rawDispatchOutbox(merchant)).toMatchObject({failed:0});
  const {rows}=await pool.query("SELECT event_id,acknowledged_at,lease_until>now() AS deferred FROM commerce.event_delivery WHERE consumer='integration:notify' AND event_id=ANY($1::uuid[])",[[first,second]]);
  expect(rows.find(row=>row.event_id===first)).toMatchObject({acknowledged_at:null,deferred:true});
  expect(rows.find(row=>row.event_id===second).acknowledged_at).not.toBeNull();
});
