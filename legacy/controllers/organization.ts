import { getQuery } from "nitro/h3";
import type { AppEvent } from "@/types/auth";
import { actor, body } from "@/utils/controller";
import { formatRows } from "@/utils/formatter";
import * as s from "@/schemas/organization";
import * as organizationServices from "@/services/organization";

export async function createOrganization(e:AppEvent){return Response.json({data:formatRows(await organizationServices.createOrganization(actor(e),s.organizationCreateInput.parse(await body(e))))},{status:201});}
export async function listOrganizations(e:AppEvent){return Response.json({data:await organizationServices.listOrganizations(actor(e))});}
export async function getOrganization(e:AppEvent){return Response.json({data:await organizationServices.getOrganization(actor(e),s.organizationIdInput.parse(getQuery(e)))});}
export async function getFullOrganization(e:AppEvent){return Response.json({data:await organizationServices.getFullOrganization(actor(e),s.organizationIdInput.parse(getQuery(e)))});}
export async function updateOrganization(e:AppEvent){return Response.json({data:await organizationServices.updateOrganization(actor(e),s.organizationUpdateInput.parse(await body(e)))});}
export async function listMembers(e:AppEvent){return Response.json({data:await organizationServices.listMembers(actor(e),s.organizationListInput.parse(getQuery(e)))});}
export async function getActiveMember(e:AppEvent){return Response.json({data:await organizationServices.getActiveMember(actor(e))});}
export async function setActiveOrganization(e:AppEvent){return Response.json({data:await organizationServices.setActiveOrganization(actor(e),s.activeOrganizationInput.parse(await body(e)))});}
export async function setActiveTeam(e:AppEvent){return Response.json({data:await organizationServices.setActiveTeam(actor(e),s.activeTeamInput.parse(await body(e)))});}
export async function getActiveContext(e:AppEvent){return Response.json({data:await organizationServices.getActiveContext(actor(e))});}
export async function createTeam(e:AppEvent){return Response.json({data:await organizationServices.createTeam(actor(e),s.teamCreateInput.parse(await body(e)))},{status:201});}
export async function updateTeam(e:AppEvent){return Response.json({data:formatRows(await organizationServices.updateTeam(actor(e),s.teamUpdateInput.parse(await body(e))))});}
export async function listTeams(e:AppEvent){return Response.json({data:formatRows(await organizationServices.listTeams(actor(e),s.organizationIdInput.parse(getQuery(e))))});}
export async function setTeamMember(e:AppEvent){return Response.json({data:await organizationServices.setTeamMember(actor(e),s.teamMemberInput.parse(await body(e)))});}
export async function addTeamMember(e:AppEvent){return Response.json({data:await organizationServices.addTeamMember(actor(e),s.teamMemberIdentityInput.parse(await body(e)))});}
export async function removeTeamMember(e:AppEvent){return Response.json({data:await organizationServices.removeTeamMember(actor(e),s.teamMemberIdentityInput.parse(await body(e)))});}
export async function listTeamMembers(e:AppEvent){return Response.json(formatRows(await organizationServices.listTeamMembers(actor(e),s.teamMemberQuery.parse(getQuery(e)))));}
export async function listTeamInvitations(e:AppEvent){return Response.json(formatRows(await organizationServices.listTeamInvitations(actor(e),s.teamMemberQuery.parse(getQuery(e)))));}
export async function updateMemberRole(e:AppEvent){return Response.json({data:await organizationServices.updateMemberRole(actor(e),s.orgMemberRoleInput.parse(await body(e)))});}
export async function removeMember(e:AppEvent){return Response.json({data:await organizationServices.removeMember(actor(e),s.orgMemberRemoveInput.parse(await body(e)))});}
export async function leaveOrganization(e:AppEvent){return Response.json({data:await organizationServices.leaveOrganization(actor(e),s.organizationIdInput.parse(await body(e)))});}
export async function transferOwnership(e:AppEvent){return Response.json({data:await organizationServices.transferOwnership(actor(e),s.transferOwnershipInput.parse(await body(e)))});}
export async function createInvitation(e:AppEvent){return Response.json({data:formatRows(await organizationServices.createInvitation(actor(e),s.invitationInput.parse(await body(e))))},{status:201});}
export async function acceptInvitation(e:AppEvent){return Response.json({data:await organizationServices.acceptInvitation(actor(e),s.invitationIdInput.parse(await body(e)))});}
export async function rejectInvitation(e:AppEvent){return Response.json({data:await organizationServices.rejectInvitation(actor(e),s.invitationIdInput.parse(await body(e)))});}
export async function cancelInvitation(e:AppEvent){return Response.json({data:formatRows(await organizationServices.cancelInvitation(actor(e),s.invitationIdInput.parse(await body(e))))});}
export async function getInvitation(e:AppEvent){return Response.json({data:await organizationServices.getInvitation(actor(e),s.invitationIdInput.parse(getQuery(e)))});}
export async function listInvitations(e:AppEvent){return Response.json({data:await organizationServices.listInvitations(actor(e),s.organizationIdInput.parse(getQuery(e)))});}
export async function listUserInvitations(e:AppEvent){return Response.json({data:await organizationServices.listUserInvitations(actor(e))});}
