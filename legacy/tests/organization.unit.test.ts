import { it, expect } from "vitest";
import { getTableConfig } from "drizzle-orm/pg-core";
import { organizations, members, teams, teamMembers, invitations, sessions, users } from "@/database/schema";
import * as s from "@/schemas/organization";
import { defaultRoles } from "better-auth/plugins/organization/access";
const organizationId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",teamId="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",userId="cccccccc-cccc-4ccc-8ccc-cccccccccccc";

it.each([
  [organizations,"organization",["id","name","slug","logo","metadata","created_at"]],
  [members,"member",["id","organization_id","user_id","role","created_at"]],
  [teams,"team",["id","name","organization_id","member_count","created_at","updated_at"]],
  [teamMembers,"team_member",["id","team_id","user_id","membership_key","created_at","role"]],
  [invitations,"invitation",["id","organization_id","email","role","status","team_id","inviter_id","expires_at","created_at"]],
  [sessions,"session",["id","token","user_id","expires_at","active_organization_id","active_team_id"]],
  [users,"user",["id","name","email","email_verified","image","created_at","updated_at"]],
] as const)("matches native table fields for %s",(table,name,columns)=>{
  const config=getTableConfig(table);
  expect(config.name).toBe(name);expect(config.schema).toBe("commerce");
  expect(config.columns.map(c=>c.name)).toEqual(expect.arrayContaining([...columns]));
  expect(config.columns.filter(c=>c.primary).map(c=>c.name)).toEqual(["id"]);
});
it("retains uniqueness for organization/user and team/user while using entity IDs",()=>{
  expect(getTableConfig(members).uniqueConstraints.map(c=>c.columns.map(col=>col.name))).toContainEqual(["organization_id","user_id"]);
  expect(getTableConfig(teamMembers).uniqueConstraints.map(c=>c.columns.map(col=>col.name))).toContainEqual(["team_id","user_id"]);
});
it("defaults invited users to member and normalizes their email",()=>{
  expect(s.invitationInput.parse({organizationId,email:"Person@Example.com"})).toEqual({organizationId,email:"person@example.com",role:"member"});
  expect(s.teamMemberInput.parse({teamId,userId}).role).toBe("member");
});
it.each(["owner","admin","manager","staff"])("does not grant %s through invitation input",role=>{
  expect(s.invitationInput.safeParse({organizationId,email:"person@example.com",role}).success).toBe(false);
});
it("never lets a creation payload choose the creator identity or owner role",()=>{
  expect(s.organizationCreateInput.safeParse({name:"Org",slug:"org",userId}).success).toBe(false);
  expect(s.organizationCreateInput.safeParse({name:"Org",slug:"org",ownerUserId:userId}).success).toBe(false);
});
it("keeps owner transfer separate from ordinary role updates",()=>{
  expect(s.orgMemberRoleInput.safeParse({organizationId,memberId:userId,role:"owner"}).success).toBe(false);
  expect(s.transferOwnershipInput.parse({organizationId,memberId:userId})).toEqual({organizationId,memberId:userId});
});
it("rejects internal tenant, ID, price and owner changes in organization updates",()=>{
  for(const data of [{ownerUserId:userId},{currency:"USD"},{status:"active"},{id:userId}])expect(s.organizationUpdateInput.safeParse({organizationId,data}).success).toBe(false);
});
it("does not convert a manager into an organization-level role",()=>{
  expect(s.orgMemberRoleInput.safeParse({organizationId,memberId:userId,role:"manager"}).success).toBe(false);
  expect(s.teamMemberInput.safeParse({teamId,userId,role:"manager"}).success).toBe(true);
  expect(defaultRoles.member.authorize({invitation:["create"]}).success).toBe(false);
});
it("rejects internal context identifiers and forged role fields in active selection",()=>{
  expect(s.activeTeamInput.safeParse({teamId,userId,role:"admin"}).success).toBe(false);
  expect(s.activeOrganizationInput.safeParse({organizationId,sessionKey:"another-session"}).success).toBe(false);
});
