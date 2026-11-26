import { beforeAll, afterAll, it, expect } from "vitest";
import { sql } from "drizzle-orm";
import { database, pool } from "@/database";
import { rows } from "@/services/helper";
import * as service from "@/services/organization";
import { setMember, createMerchant } from "@/services/merchant";
import { setStoreMember } from "@/services/store-membership";
import type { Actor } from "@/types/auth";
import { createCommerceRouter } from "@/routes/[...path]";

const actors = Array.from({ length: 12 }, () => ({ id: crypto.randomUUID(), subject: "organization-cloud-" + crypto.randomUUID(), application: "restaurant", sessionKey: crypto.randomUUID() } satisfies Actor));
const [owner, admin, manager, recipient, stranger, unverified, replacement, otherRecipient, expiredUser, canceledUser, rejectedUser, revokedUser] = actors as [Actor,Actor,Actor,Actor,Actor,Actor,Actor,Actor,Actor,Actor,Actor,Actor];
let orgId: string, foreignId: string, teamA: string, teamB: string;
let invitationId: string;
const email = (a: Actor) => a.id + "@example.invalid";

beforeAll(async () => {
  for (const a of actors) await database.execute(sql`INSERT INTO commerce."user"(id,external_user_id,email,name,email_verified) VALUES(${a.id}::uuid,${a.subject},${email(a)},'Organization fixture',${a!==unverified})`);
  const org = await service.createOrganization(owner, { name: "Native org fixture", slug: "native-" + crypto.randomUUID(), currency: "VND" }) as { id: string };
  orgId = org.id;
  const a = await service.createTeam(owner, { organizationId: orgId, name: "Branch A" }) as { id: string };
  const b = await service.createTeam(owner, { organizationId: orgId, name: "Branch B" }) as { id: string };
  teamA = a.id; teamB = b.id;
  foreignId = String((await createMerchant(stranger, { name: "Other org", currency: "VND" }))!.id);
  for (const a of [admin,manager,replacement]) await setMember(owner,orgId,{userId:a.id,role:a===admin?"admin":"member"});
  await setStoreMember(owner,orgId,teamA,{userId:manager.id,role:"manager"});
});
afterAll(async () => {
  try {
    for (const a of actors) await database.execute(sql`DELETE FROM commerce.organization WHERE owner_user_id=${a.id}::uuid AND EXISTS(SELECT 1 FROM commerce."user" u WHERE u.id=${a.id}::uuid AND u.external_user_id=${a.subject})`);
    for (const a of actors) await database.execute(sql`DELETE FROM commerce."user" WHERE id=${a.id}::uuid AND external_user_id=${a.subject}`);
  } finally { await pool.end(); }
});

it("creates native organization/member IDs and timestamps with no owner team assignment", async () => {
  expect(orgId).toMatch(/^[0-9a-f-]{36}$/);
  const [member] = await rows(sql`SELECT id,created_at,role FROM commerce.member WHERE organization_id=${orgId}::uuid AND user_id=${owner.id}::uuid`);
  expect(member).toMatchObject({ role: "owner", id: expect.any(String) });
  expect(Number.isFinite(new Date(member!.created_at).getTime())).toBe(true);
  expect(await rows(sql`SELECT id FROM commerce.team_member WHERE user_id=${owner.id}::uuid`)).toEqual([]);
});
it("uses native organization list/get APIs", async () => {
  expect(await service.listOrganizations(owner)).toEqual(expect.arrayContaining([expect.objectContaining({id:orgId})]));
  expect(await service.getOrganization(owner,{organizationId:orgId})).toMatchObject({id:orgId,name:"Native org fixture"});
});
it("lets org admins select any team without a team assignment", async () => {
  expect(await service.setActiveTeam(admin,{teamId:teamB})).toEqual({activeOrganizationId:orgId,activeTeamId:teamB});
  expect(await service.getActiveContext(admin)).toEqual({activeOrganizationId:orgId,activeTeamId:teamB});
  expect(await rows(sql`SELECT id FROM commerce.team_member WHERE user_id=${admin.id}::uuid`)).toEqual([]);
});
it("keeps active selection isolated by verified SSO session and user", async () => {
  expect(await service.getActiveContext({...admin,sessionKey:"second-session"})).toEqual({activeOrganizationId:null,activeTeamId:null});
  expect(await service.getActiveContext(recipient)).toEqual({activeOrganizationId:null,activeTeamId:null});
  await expect(service.setActiveTeam(manager,{teamId:teamB})).rejects.toMatchObject({status:403});
  await expect(service.setActiveOrganization(owner,{organizationId:foreignId})).rejects.toMatchObject({status:403});
});
it("creates a native invitation that grants only member", async () => {
  const invite = await service.createInvitation(owner,{organizationId:orgId,email:email(recipient),role:"member",teamId:teamA}) as {id:string};
  invitationId=invite.id;
  const [stored] = await rows(sql`SELECT role,status,team_id FROM commerce.invitation WHERE id=${invitationId}::uuid`);
  expect(stored).toMatchObject({role:"member",status:"pending",team_id:teamA});
});
it("rejects invitation acceptance by the wrong account", async () => {
  await expect(service.acceptInvitation(stranger,{invitationId})).rejects.toMatchObject({status:403});
});
it("accepts through the native plugin atomically and defaults the team role to member", async () => {
  await service.acceptInvitation(recipient,{invitationId});
  const [member]=await rows(sql`SELECT m.role org_role,tm.role team_role,tm.id,tm.membership_key FROM commerce.member m JOIN commerce.team_member tm ON tm.organization_id=m.organization_id AND tm.user_id=m.user_id WHERE m.organization_id=${orgId}::uuid AND m.user_id=${recipient.id}::uuid`);
  expect(member).toMatchObject({org_role:"member",team_role:"member",id:expect.any(String),membership_key:expect.any(String)});
  await expect(service.acceptInvitation(recipient,{invitationId})).rejects.toBeDefined();
});
it("lets a branch manager change a new member's branch role without an org promotion", async () => {
  await service.setTeamMember(manager,{teamId:teamA,userId:recipient.id,role:"staff"});
  const [member]=await rows(sql`SELECT role FROM commerce.member WHERE organization_id=${orgId}::uuid AND user_id=${recipient.id}::uuid`);
  expect(member!.role).toBe("member");
  await expect(service.setTeamMember(manager,{teamId:teamB,userId:recipient.id,role:"staff"})).rejects.toMatchObject({status:403});
});

it("allows manager invitations only for the managed team",async()=>{
  await expect(service.createInvitation(manager,{organizationId:orgId,teamId:teamB,email:email(otherRecipient),role:"member"})).rejects.toMatchObject({status:403});
  await expect(service.createInvitation(manager,{organizationId:orgId,email:email(otherRecipient),role:"member"})).rejects.toMatchObject({status:403});
  await expect(service.createInvitation(recipient,{organizationId:orgId,teamId:teamA,email:email(otherRecipient),role:"member"})).rejects.toMatchObject({status:403});
  const invitation=await service.createInvitation(manager,{organizationId:orgId,teamId:teamA,email:email(otherRecipient),role:"member"}) as {id:string};
  const results=await Promise.allSettled([service.acceptInvitation(otherRecipient,{invitationId:invitation.id}),service.acceptInvitation(otherRecipient,{invitationId:invitation.id})]);
  expect(results.filter(result=>result.status==="fulfilled")).toHaveLength(1);
  const [count]=await rows(sql`SELECT count(*)::int total FROM commerce.member WHERE organization_id=${orgId}::uuid AND user_id=${otherRecipient.id}::uuid`);
  expect(count!.total).toBe(1);
});
it("requires a verified SSO email before accepting an invitation",async()=>{
  const invitation=await service.createInvitation(owner,{organizationId:orgId,teamId:teamA,email:email(unverified),role:"member"}) as {id:string};
  await expect(service.acceptInvitation(unverified,{invitationId:invitation.id})).rejects.toMatchObject({status:403});
  expect(await rows(sql`SELECT id FROM commerce.member WHERE organization_id=${orgId}::uuid AND user_id=${unverified.id}::uuid`)).toEqual([]);
  expect((await rows(sql`SELECT status FROM commerce.invitation WHERE id=${invitation.id}::uuid`))[0]!.status).toBe("pending");
});
it("rejects expired invitations without creating membership",async()=>{
  const invitation=await service.createInvitation(owner,{organizationId:orgId,email:email(expiredUser),role:"member"}) as {id:string};
  await database.execute(sql`UPDATE commerce.invitation SET expires_at=now()-interval '1 minute' WHERE id=${invitation.id}::uuid`);
  await expect(service.acceptInvitation(expiredUser,{invitationId:invitation.id})).rejects.toBeDefined();
  expect(await rows(sql`SELECT id FROM commerce.member WHERE organization_id=${orgId}::uuid AND user_id=${expiredUser.id}::uuid`)).toEqual([]);
});
it("supports native cancellation and rejection with no later acceptance",async()=>{
  const canceled=await service.createInvitation(owner,{organizationId:orgId,email:email(canceledUser),role:"member"}) as {id:string};
  await service.cancelInvitation(admin,{invitationId:canceled.id});
  await expect(service.acceptInvitation(canceledUser,{invitationId:canceled.id})).rejects.toBeDefined();
  expect((await rows(sql`SELECT status FROM commerce.invitation WHERE id=${canceled.id}::uuid`))[0]!.status).toBe("canceled");
  const rejected=await service.createInvitation(owner,{organizationId:orgId,email:email(rejectedUser),role:"member"}) as {id:string};
  await service.rejectInvitation(rejectedUser,{invitationId:rejected.id});
  await expect(service.acceptInvitation(rejectedUser,{invitationId:rejected.id})).rejects.toBeDefined();
  expect((await rows(sql`SELECT status FROM commerce.invitation WHERE id=${rejected.id}::uuid`))[0]!.status).toBe("rejected");
});
it("does not honor a manager invitation after that manager loses authority",async()=>{
  const invitation=await service.createInvitation(manager,{organizationId:orgId,teamId:teamA,email:email(revokedUser),role:"member"}) as {id:string};
  await setStoreMember(owner,orgId,teamA,{userId:manager.id,role:"staff"});
  await expect(service.acceptInvitation(revokedUser,{invitationId:invitation.id})).rejects.toMatchObject({status:403,code:"inviter_permission_revoked"});
  await setStoreMember(owner,orgId,teamA,{userId:manager.id,role:"manager"});
});
it("updates org/team metadata through native APIs and scopes manager edits",async()=>{
  await service.updateOrganization(owner,{organizationId:orgId,data:{name:"Updated fixture"}});
  expect(await service.getOrganization(admin,{organizationId:orgId})).toMatchObject({name:"Updated fixture"});
  await expect(service.updateOrganization(manager,{organizationId:orgId,data:{name:"Denied"}})).rejects.toMatchObject({status:403});
  await service.updateTeam(owner,{organizationId:orgId,teamId:teamB,data:{name:"Updated B"}});
  await service.updateTeam(manager,{organizationId:orgId,teamId:teamA,data:{name:"Updated A"}});
  await expect(service.updateTeam(manager,{organizationId:orgId,teamId:teamB,data:{name:"Denied"}})).rejects.toMatchObject({status:403});
});
it("paginates native member lists with a total beyond the last page",async()=>{
  const result=await service.listMembers(owner,{organizationId:orgId,limit:1,offset:1000}) as {members:unknown[];total:number};
  expect(result.members).toEqual([]);expect(result.total).toBeGreaterThan(3);
  await expect(service.listMembers(manager,{organizationId:orgId,limit:1,offset:0})).rejects.toMatchObject({status:403});
});
it("reports the org role separately from the selected team's operational role",async()=>{
  await service.setActiveTeam(manager,{teamId:teamA});
  expect(await service.getActiveMember(manager)).toMatchObject({role:"member",organizationId:orgId,userId:manager.id});
});
it("clears active team immediately after assignment revocation",async()=>{
  await service.setActiveTeam(recipient,{teamId:teamA});
  await service.removeTeamMember(owner,{teamId:teamA,userId:recipient.id});
  expect(await service.getActiveContext(recipient)).toEqual({activeOrganizationId:orgId,activeTeamId:null});
  await expect(service.setActiveTeam(recipient,{teamId:teamA})).rejects.toMatchObject({status:403});
});
it("clears organization context and assignments when removing an org member",async()=>{
  const [member]=await rows(sql`SELECT id FROM commerce.member WHERE organization_id=${orgId}::uuid AND user_id=${recipient.id}::uuid`);
  await service.removeMember(owner,{organizationId:orgId,memberId:String(member!.id)});
  expect(await service.getActiveContext(recipient)).toEqual({activeOrganizationId:null,activeTeamId:null});
  expect(await rows(sql`SELECT id FROM commerce.team_member WHERE user_id=${recipient.id}::uuid AND organization_id=${orgId}::uuid`)).toEqual([]);
});
it("transfers ownership atomically and protects the new owner",async()=>{
  const [target]=await rows(sql`SELECT id FROM commerce.member WHERE organization_id=${orgId}::uuid AND user_id=${replacement.id}::uuid`);
  const memberId=String(target!.id);
  await expect(service.transferOwnership(manager,{organizationId:orgId,memberId})).rejects.toMatchObject({status:403});
  await expect(service.leaveOrganization(owner,{organizationId:orgId})).rejects.toMatchObject({status:409});
  expect(await service.transferOwnership(owner,{organizationId:orgId,memberId})).toEqual({organizationId:orgId,ownerUserId:replacement.id});
  expect((await rows(sql`SELECT role FROM commerce.member WHERE organization_id=${orgId}::uuid AND user_id=${owner.id}::uuid`))[0]!.role).toBe("admin");
  await expect(service.removeMember(owner,{organizationId:orgId,memberId})).rejects.toMatchObject({status:409});
  await expect(service.leaveOrganization(replacement,{organizationId:orgId})).rejects.toMatchObject({status:409});
  expect(await rows(sql`SELECT id FROM commerce.team_member WHERE user_id=${replacement.id}::uuid`)).toEqual([]);
});
it("allows an ordinary member to leave and removes branch authority",async()=>{
  await service.leaveOrganization(otherRecipient,{organizationId:orgId});
  expect(await rows(sql`SELECT id FROM commerce.team_member WHERE user_id=${otherRecipient.id}::uuid AND organization_id=${orgId}::uuid`)).toEqual([]);
  await expect(service.setActiveOrganization(otherRecipient,{organizationId:orgId})).rejects.toMatchObject({status:403});
});
it("does not mount a core auth handler and requires bearer auth on organization routes",async()=>{
  const router=createCommerceRouter();
  expect((await router.request("/commerce/internal-organization/sign-up/email",{method:"POST",body:"{}"})).status).toBe(404);
  for(const path of ["create","invite-member","set-active","transfer-ownership"]){expect((await router.request("/commerce/organization/"+path,{method:"POST",body:"{}"})).status).toBe(401);}
  expect((await rows(sql`SELECT count(*)::int total FROM commerce.account`))[0]!.total).toBe(0);
  expect((await rows(sql`SELECT count(*)::int total FROM commerce.verification`))[0]!.total).toBe(0);
});
it("returns native full organization data only to organization administrators",async()=>{
  expect(await service.getFullOrganization(replacement,{organizationId:orgId})).toMatchObject({id:orgId,members:expect.any(Array),teams:expect.any(Array)});
  await expect(service.getFullOrganization(manager,{organizationId:orgId})).rejects.toMatchObject({status:403});
});
it("lets a manager search only their own team's invitations with accurate totals",async()=>{
  const result=await service.listTeamInvitations(manager,{teamId:teamA,q:email(unverified),limit:10,offset:100});
  expect(result).toMatchObject({data:[],pagination:{total:1,hasMore:false}});
  await expect(service.listTeamInvitations(manager,{teamId:teamB,q:"",limit:10,offset:0})).rejects.toMatchObject({status:403});
});
