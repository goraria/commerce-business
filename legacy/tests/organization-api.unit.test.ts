import { beforeEach, it, expect, vi } from "vitest";
import { H3 } from "nitro/h3";
import type { AppEvent } from "@/types/auth";
vi.mock("@/services/organization",()=>({createInvitation:vi.fn(),transferOwnership:vi.fn(),setActiveTeam:vi.fn(),setTeamMember:vi.fn()}));
import * as service from "@/services/organization";
import * as controller from "@/controllers/organization";
import errorHandler from "@/app/error";
const id="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const actor={id,subject:"organization-unit",application:"restaurant"};
function app(){const a=new H3({onError:errorHandler,silent:true});a.use(e=>{(e as AppEvent).context.actor=actor;});a.post("/invite",controller.createInvitation);a.post("/transfer",controller.transferOwnership);a.post("/active",controller.setActiveTeam);return a;}
beforeEach(()=>vi.clearAllMocks());
it("validates the default member invitation before calling its service",async()=>{
  vi.mocked(service.createInvitation).mockResolvedValue({id});
  const r=await app().request("/invite",{method:"POST",body:JSON.stringify({organizationId:id,email:"Person@Example.com"}),headers:{"content-type":"application/json"}});
  expect(r.status).toBe(201);expect(service.createInvitation).toHaveBeenCalledWith(actor,{organizationId:id,email:"person@example.com",role:"member"});
});
it("rejects an elevated invitation without entering the service",async()=>{
  const r=await app().request("/invite",{method:"POST",body:JSON.stringify({organizationId:id,email:"person@example.com",role:"admin"})});
  expect(r.status).toBe(422);expect(service.createInvitation).not.toHaveBeenCalled();
});
it("validates transfer membership IDs rather than accepting an arbitrary new owner field",async()=>{
  const r=await app().request("/transfer",{method:"POST",body:JSON.stringify({organizationId:id,userId:id})});
  expect(r.status).toBe(422);expect(service.transferOwnership).not.toHaveBeenCalled();
});
it("rejects active selection payloads that try to overwrite the verified user",async()=>{
  const r=await app().request("/active",{method:"POST",body:JSON.stringify({teamId:id,userId:id})});
  expect(r.status).toBe(422);expect(service.setActiveTeam).not.toHaveBeenCalled();
});
