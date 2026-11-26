import { sql } from "drizzle-orm";
import { database } from "@/database";
import {
  rows,
  fail,
  checkMember,
  checkOrgMember,
  checkMerchant,
  checkStoreMember,
  checkTeamExists,
  checkOrganizationMemberExists,
  checkInvitationExists,
  syncTeamMemberCount,
  emit,
} from "@/services/helper";
import {
  withOrganizationActor,
  invokeOrganization,
} from "@/lib/auth/organization";
import { setMember, listStore } from "@/services/merchant";
import { setStoreMember, listStoreMembers } from "@/services/store-membership";
import type { Actor } from "@/types/auth";
import type { z } from "@gorth-com/structure/cores/zod";
import type * as s from "@/schemas/organization";
import { pageInput } from "@/schemas/commerce";
import { formatOrganizationRecord } from "@/utils/formatter";

export async function createOrganization(
  a: Actor,
  p: z.infer<typeof s.organizationCreateInput>,
) {
  return withOrganizationActor(a, () =>
    invokeOrganization("createOrganization", {
      body: {
        ...p,
        businessKind:
          p.businessKind ??
          (a.application === "restaurant" ? "restaurant" : "retail"),
      },
    }),
  );
}
export async function listOrganizations(a: Actor) {
  return withOrganizationActor(a, () =>
    invokeOrganization("listOrganizations"),
  );
}
export async function getOrganization(
  a: Actor,
  p: z.infer<typeof s.organizationIdInput>,
) {
  await database.transaction((tx) => checkOrgMember(a, p.organizationId, tx));
  return withOrganizationActor(a, () =>
    invokeOrganization("getOrganization", { query: p }),
  );
}
export async function getFullOrganization(
  a: Actor,
  p: z.infer<typeof s.organizationIdInput>,
) {
  await database.transaction((tx) => checkMember(a, p.organizationId, [], tx));
  return withOrganizationActor(a, () =>
    invokeOrganization("getFullOrganization", { query: p }),
  );
}
export async function updateOrganization(
  a: Actor,
  p: z.infer<typeof s.organizationUpdateInput>,
) {
  await database.transaction((tx) => checkMember(a, p.organizationId, [], tx));
  return withOrganizationActor(a, () =>
    invokeOrganization("updateOrganization", { body: p }),
  );
}
export async function listMembers(
  a: Actor,
  p: z.infer<typeof s.organizationListInput>,
) {
  await database.transaction((tx) => checkMember(a, p.organizationId, [], tx));
  return withOrganizationActor(a, () =>
    invokeOrganization("listMembers", {
      query: {
        ...p,
        ...(p.searchValue
          ? { searchField: "name", searchOperator: "contains" }
          : {}),
      },
    }),
  );
}
export async function getActiveMember(a: Actor) {
  return withOrganizationActor(a, () => invokeOrganization("getActiveMember"));
}
export async function setActiveOrganization(
  a: Actor,
  p: z.infer<typeof s.activeOrganizationInput>,
) {
  if (p.organizationId)
    await database.transaction((tx) =>
      checkOrgMember(a, p.organizationId!, tx),
    );
  return withOrganizationActor(a, async (context) => {
    await invokeOrganization("setActiveOrganization", { body: p });
    await database.execute(
      sql`UPDATE commerce.session SET active_team_id=NULL WHERE id=${context.session.id}::uuid`,
    );
    return { activeOrganizationId: p.organizationId, activeTeamId: null };
  });
}
export async function setActiveTeam(
  a: Actor,
  p: z.infer<typeof s.activeTeamInput>,
) {
  const team = p.teamId ? await checkTeamExists(p.teamId) : null;
  if (team)
    await database.transaction((tx) =>
      checkStoreMember(
        a,
        team.organization_id,
        team.id,
        [
          "member",
          "manager",
          "staff",
          "viewer",
          "catalog",
          "inventory",
          "fulfillment",
          "finance",
          "support",
        ],
        tx,
      ),
    );
  return withOrganizationActor(a, async (context) => {
    if (team) {
      await invokeOrganization("setActiveOrganization", {
        body: { organizationId: team.organization_id },
      });
      context.session.activeOrganizationId = team.organization_id;
      context.session.activeTeamId = null;
      const [member] = await rows(
        sql`SELECT role FROM commerce.member WHERE organization_id=${team.organization_id}::uuid AND user_id=${a.id}::uuid`,
      );
      // Native setActiveTeam requires team membership. Org admins deliberately
      // have none, so only this validated selection update is a Commerce extension.
      if (member?.role === "member")
        await invokeOrganization("setActiveTeam", { body: p });
    }
    await database.execute(
      sql`UPDATE commerce.session SET active_organization_id=${team?.organization_id ?? context.session.activeOrganizationId}::uuid,active_team_id=${p.teamId}::uuid,updated_at=now() WHERE id=${context.session.id}::uuid`,
    );
    return {
      activeOrganizationId:
        team?.organization_id ?? context.session.activeOrganizationId,
      activeTeamId: p.teamId,
    };
  });
}
export async function getActiveContext(a: Actor) {
  return withOrganizationActor(a, async (context) => ({
    activeOrganizationId: context.session.activeOrganizationId,
    activeTeamId: context.session.activeTeamId,
  }));
}
export async function createTeam(
  a: Actor,
  p: z.infer<typeof s.teamCreateInput>,
) {
  await database.transaction((tx) => checkMember(a, p.organizationId, [], tx));
  return withOrganizationActor(a, () =>
    invokeOrganization("createTeam", { body: p }),
  );
}
export async function updateTeam(
  a: Actor,
  p: z.infer<typeof s.teamUpdateInput>,
) {
  const access = await database.transaction((tx) =>
    checkStoreMember(a, p.organizationId, p.teamId, [], tx),
  );
  if (access.orgRole === "member") {
    return database.transaction(async (tx) => {
      await checkStoreMember(a, p.organizationId, p.teamId, [], tx);
      const [team] = await rows(
        sql`UPDATE commerce.team SET name=${p.data.name},updated_at=now() WHERE id=${p.teamId}::uuid AND organization_id=${p.organizationId}::uuid RETURNING id,name,organization_id,created_at,updated_at`,
        tx,
      );
      return formatOrganizationRecord(team!);
    });
  }
  return withOrganizationActor(a, () =>
    invokeOrganization("updateTeam", {
      body: { teamId: p.teamId, data: p.data },
    }),
  );
}
export async function listTeams(
  a: Actor,
  p: z.infer<typeof s.organizationIdInput>,
) {
  return (
    await listStore(a, p.organizationId, pageInput.parse({ limit: 100 }))
  ).map((row) =>
    formatOrganizationRecord({ ...row, organization_id: p.organizationId }),
  );
}
export async function setTeamMember(
  a: Actor,
  p: z.infer<typeof s.teamMemberInput>,
) {
  const team = await checkTeamExists(p.teamId);
  return setStoreMember(a, team.organization_id, team.id, {
    userId: p.userId,
    role: p.role,
  });
}
export async function addTeamMember(
  a: Actor,
  p: z.infer<typeof s.teamMemberIdentityInput>,
) {
  return setTeamMember(a, { ...p, role: "member" });
}
export async function removeTeamMember(
  a: Actor,
  p: z.infer<typeof s.teamMemberIdentityInput>,
) {
  return setTeamMember(a, { ...p, role: null });
}
export async function listTeamMembers(
  a: Actor,
  p: z.infer<typeof s.teamMemberQuery>,
) {
  const team = await checkTeamExists(p.teamId);
  const result = await listStoreMembers(a, team.organization_id, p.teamId, {
    q: p.q,
    limit: p.limit,
    offset: p.offset,
  });
  return { ...result, data: result.data.map(formatOrganizationRecord) };
}
export async function listTeamInvitations(
  a: Actor,
  p: z.infer<typeof s.teamMemberQuery>,
) {
  return database.transaction(async (tx) => {
    const team = await checkTeamExists(p.teamId, tx);
    await checkStoreMember(a, team.organization_id, p.teamId, [], tx);
    const where = sql`organization_id=${team.organization_id}::uuid AND team_id=${p.teamId} AND email ILIKE ${"%" + p.q + "%"}`;
    const data = await rows(
      sql`SELECT id,organization_id AS "organizationId",email,role,status,team_id AS "teamId",inviter_id AS "inviterId",expires_at AS "expiresAt",created_at AS "createdAt" FROM commerce.invitation WHERE ${where} ORDER BY created_at DESC,id LIMIT ${p.limit} OFFSET ${p.offset}`,
      tx,
    );
    const [count] = await rows<{ total: number }>(
      sql`SELECT count(*)::int total FROM commerce.invitation WHERE ${where}`,
      tx,
    );
    return {
      data,
      pagination: {
        total: count!.total,
        limit: p.limit,
        offset: p.offset,
        hasMore: p.offset + data.length < count!.total,
      },
    };
  });
}
export async function updateMemberRole(
  a: Actor,
  p: z.infer<typeof s.orgMemberRoleInput>,
) {
  const member = await checkOrganizationMemberExists(
    p.organizationId,
    p.memberId,
  );
  return setMember(a, p.organizationId, {
    userId: member.user_id,
    role: p.role,
  });
}
export async function removeMember(
  a: Actor,
  p: z.infer<typeof s.orgMemberRemoveInput>,
) {
  const member = await checkOrganizationMemberExists(
    p.organizationId,
    p.memberId,
  );
  return setMember(a, p.organizationId, { userId: member.user_id, role: null });
}
export async function leaveOrganization(
  a: Actor,
  p: z.infer<typeof s.organizationIdInput>,
) {
  return database.transaction(async (tx) => {
    const caller = await checkOrgMember(a, p.organizationId, tx);
    if (caller.role === "owner") fail(409, "transfer_ownership_before_leaving");
    await tx.execute(
      sql`DELETE FROM commerce.member WHERE organization_id=${p.organizationId}::uuid AND user_id=${a.id}::uuid`,
    );
    await syncTeamMemberCount(p.organizationId, tx);
    await emit(tx, p.organizationId, "commerce.member.left", a.id);
    return { left: true };
  });
}
export async function transferOwnership(
  a: Actor,
  p: z.infer<typeof s.transferOwnershipInput>,
) {
  return database.transaction(async (tx) => {
    const org = await checkMerchant(p.organizationId, tx);
    const caller = await checkOrgMember(a, p.organizationId, tx);
    if (caller.role !== "owner" || org.owner_user_id !== a.id)
      fail(403, "owner_required");
    const member = await checkOrganizationMemberExists(
      p.organizationId,
      p.memberId,
      tx,
    );
    if (member.user_id === a.id) fail(409, "already_owner");
    const [target] = await rows(
      sql`SELECT id FROM commerce."user" WHERE id=${member.user_id}::uuid AND status='active'`,
      tx,
    );
    if (!target) fail(409, "inactive_member");
    await tx.execute(
      sql`UPDATE commerce.member SET role='owner' WHERE id=${member.id}::uuid`,
    );
    await tx.execute(
      sql`UPDATE commerce.organization SET owner_user_id=${member.user_id}::uuid WHERE id=${p.organizationId}::uuid`,
    );
    await tx.execute(
      sql`UPDATE commerce.member SET role='admin' WHERE organization_id=${p.organizationId}::uuid AND user_id=${a.id}::uuid`,
    );
    await syncTeamMemberCount(p.organizationId, tx);
    await emit(
      tx,
      p.organizationId,
      "commerce.organization.owner.transferred",
      member.user_id,
      { previousOwnerId: a.id },
    );
    return { organizationId: p.organizationId, ownerUserId: member.user_id };
  });
}
export async function createInvitation(
  a: Actor,
  p: z.infer<typeof s.invitationInput>,
) {
  const caller = await database.transaction(async (tx) => {
    const caller = p.teamId
      ? await checkStoreMember(a, p.organizationId, p.teamId, [], tx)
      : await checkMember(a, p.organizationId, [], tx);
    return "orgRole" in caller ? caller.orgRole : caller.role;
  });
  if (caller !== "member") {
    await database.execute(
      sql`UPDATE commerce.invitation SET status='canceled' WHERE organization_id=${p.organizationId}::uuid AND lower(email)=${p.email} AND status='pending' AND expires_at<=now()`,
    );
    return withOrganizationActor(a, () =>
      invokeOrganization("createInvitation", { body: p }),
    );
  }
  // Better Auth's default org-member role cannot invite. Branch managers get
  // this strictly scoped extension, without granting organization permissions.
  return database.transaction(async (tx) => {
    await checkStoreMember(a, p.organizationId, p.teamId!, [], tx);
    if (
      (
        await rows(
          sql`SELECT 1 FROM commerce.member m JOIN commerce."user" u ON u.id=m.user_id WHERE m.organization_id=${p.organizationId}::uuid AND lower(u.email)=${p.email}`,
          tx,
        )
      ).length
    )
      fail(409, "already_an_org_member");
    const [count] = await rows<{ total: number }>(
      sql`SELECT count(*)::int total FROM commerce.invitation WHERE organization_id=${p.organizationId}::uuid AND status='pending' AND expires_at>now()`,
      tx,
    );
    if (count!.total >= 100) fail(409, "invitation_limit");
    await tx.execute(
      sql`UPDATE commerce.invitation SET status='canceled' WHERE organization_id=${p.organizationId}::uuid AND lower(email)=${p.email} AND status='pending' AND expires_at<=now()`,
    );
    const [invitation] = await rows(
      sql`INSERT INTO commerce.invitation(organization_id,email,role,team_id,inviter_id,expires_at) VALUES(${p.organizationId}::uuid,${p.email},'member',${p.teamId},${a.id}::uuid,now()+interval '48 hours') RETURNING id,organization_id,email,role,status,team_id,inviter_id,expires_at,created_at`,
      tx,
    );
    await emit(
      tx,
      p.organizationId,
      "commerce.organization.invitation.created",
      String(invitation!.id),
    );
    return formatOrganizationRecord(invitation!);
  });
}
export async function acceptInvitation(
  a: Actor,
  p: z.infer<typeof s.invitationIdInput>,
) {
  const invitation = await checkInvitationExists(p.invitationId);
  // Recheck the inviter's authority: a revoked manager's pending invite does
  // not grant access later. Invites never grant elevated roles on acceptance.
  const [inviter] = await rows(
    sql`SELECT m.role FROM commerce.member m JOIN commerce."user" u ON u.id=m.user_id AND u.status='active' JOIN commerce.organization o ON o.id=m.organization_id AND o.status='active' WHERE m.organization_id=${invitation.organization_id}::uuid AND m.user_id=${invitation.inviter_id}::uuid AND (m.role IN('owner','admin') OR EXISTS(SELECT 1 FROM commerce.team_member tm JOIN commerce.team t ON t.id=tm.team_id AND t.active WHERE tm.organization_id=m.organization_id AND tm.user_id=m.user_id AND tm.team_id::text=${invitation.team_id} AND tm.role='manager'))`,
  );
  if (!inviter) fail(403, "inviter_permission_revoked");
  if (invitation.team_id) {
    const team = await checkTeamExists(invitation.team_id);
    if (!team.active || team.organization_id !== invitation.organization_id)
      fail(409, "invited_team_unavailable");
  }
  return withOrganizationActor(a, () =>
    invokeOrganization("acceptInvitation", { body: p }),
  );
}
export async function rejectInvitation(
  a: Actor,
  p: z.infer<typeof s.invitationIdInput>,
) {
  return withOrganizationActor(a, () =>
    invokeOrganization("rejectInvitation", { body: p }),
  );
}
export async function getInvitation(
  a: Actor,
  p: z.infer<typeof s.invitationIdInput>,
) {
  return withOrganizationActor(a, () =>
    invokeOrganization("getInvitation", { query: p }),
  );
}
export async function cancelInvitation(
  a: Actor,
  p: z.infer<typeof s.invitationIdInput>,
) {
  const invitation = await checkInvitationExists(p.invitationId);
  const caller = await database.transaction(async (tx) =>
    invitation.team_id
      ? checkStoreMember(
          a,
          invitation.organization_id,
          invitation.team_id,
          [],
          tx,
        )
      : checkMember(a, invitation.organization_id, [], tx),
  );
  if (("orgRole" in caller ? caller.orgRole : caller.role) !== "member")
    return withOrganizationActor(a, () =>
      invokeOrganization("cancelInvitation", { body: p }),
    );
  return database.transaction(async (tx) => {
    await checkStoreMember(
      a,
      invitation.organization_id,
      invitation.team_id!,
      [],
      tx,
    );
    const [result] = await rows(
      sql`UPDATE commerce.invitation SET status='canceled' WHERE id=${p.invitationId}::uuid AND status='pending' RETURNING id,status`,
      tx,
    );
    if (!result) fail(409, "invitation_not_pending");
    return result;
  });
}
export async function listInvitations(
  a: Actor,
  p: z.infer<typeof s.organizationIdInput>,
) {
  await database.transaction((tx) => checkMember(a, p.organizationId, [], tx));
  return withOrganizationActor(a, () =>
    invokeOrganization("listInvitations", { query: p }),
  );
}
export async function listUserInvitations(a: Actor) {
  return withOrganizationActor(a, () =>
    invokeOrganization("listUserInvitations"),
  );
}
