import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import { betterAuth } from "better-auth";
import { createAuthMiddleware, APIError } from "better-auth/api";
import { organization } from "better-auth/plugins/organization";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { database } from "@/database";
import { users, organizations, members, teams, teamMembers, invitations, sessions, accounts, verifications } from "@/database/schema";
import { serviceUrl } from "@/utils/environment";
import { rows, fingerprint, fail } from "@/services/helper";
import type { Actor } from "@/types/auth";

interface TrustedOrganizationSession {
  user: { id: string; name: string; email: string; emailVerified: boolean; image: string | null; createdAt: Date; updatedAt: Date };
  session: { id: string; userId: string; token: string; expiresAt: Date; createdAt: Date; updatedAt: Date; activeOrganizationId: string | null; activeTeamId: string | null };
}
const trusted = new AsyncLocalStorage<TrustedOrganizationSession>();

export const commerceOrganizationPlugin = organization({
  teams: { enabled: true, defaultTeam: { enabled: false }, maximumMembersPerTeam: 1000 },
  membershipLimit: 1000,
  invitationExpiresIn: 48 * 60 * 60,
  invitationLimit: 100,
  cancelPendingInvitationsOnReInvite: false,
  disableOrganizationDeletion: true,
  requireEmailVerificationOnInvitation: true,
  schema: {
    organization: { additionalFields: {
      ownerUserId: { type: "string", required: true, input: false },
      currency: { type: "string", required: true, defaultValue: "VND" },
      businessKind: { type: "string", required: true, defaultValue: "retail" },
      status: { type: "string", required: true, defaultValue: "active", input: false },
    } },
    team: { additionalFields: { code: { type: "string", required: false } } },
  },
  organizationHooks: {
    beforeCreateOrganization: async ({ organization: org, user }) => ({ data: { ...org, ownerUserId: user.id } }),
    beforeCreateInvitation: async ({ invitation }) => {
      if (invitation.role !== "member") throw new APIError("FORBIDDEN", { message: "New invitations must use the member role" });
    },
  },
});

// Private plugin host only: no handler or login endpoint is exported/mounted.
// The ephemeral key signs only discarded internal response cookies. Browser/app
// authentication remains the existing SSO bearer verifier, on every public route.
const native = betterAuth({
  baseURL: serviceUrl || "http://localhost:5059",
  basePath: "/commerce/internal-organization",
  secret: randomBytes(48).toString("base64"),
  database: drizzleAdapter(database, { provider: "pg", schemaName: "commerce", transaction: true, schema: {
    user: users, organization: organizations, member: members, team: teams,
    teamMember: teamMembers, invitation: invitations, session: sessions, account: accounts, verification: verifications,
  } }),
  advanced: { database: { generateId: "uuid" } },
  emailAndPassword: { enabled: false },
  user: { additionalFields: { externalUserId: { type: "string", required: true, input: false } } },
  session: { additionalFields: { contextKey: { type: "string", required: true, input: false } } },
  plugins: [commerceOrganizationPlugin, { id: "commerce-team-role", schema: {
    teamMember: { fields: { role: { type: "string", required: true, defaultValue: "member", input: false }, organizationId: { type: "string", required: false, input: false } } },
  } }],
  hooks: { before: createAuthMiddleware(async ctx => {
    const session = trusted.getStore();
    if (!session) throw new APIError("UNAUTHORIZED", { message: "Verified Commerce actor required" });
    ctx.context.session = session;
  }) },
});

export async function withOrganizationActor<T>(actor: Actor, action: (context: TrustedOrganizationSession) => Promise<T>) {
  const [user] = await rows<TrustedOrganizationSession["user"]>(sql`SELECT id,name,email,email_verified AS "emailVerified",image,created_at AS "createdAt",updated_at AS "updatedAt" FROM commerce."user" WHERE id=${actor.id}::uuid AND external_user_id=${actor.subject} AND status='active'`);
  if (!user) fail(401, "invalid_organization_actor");
  user.createdAt=new Date(user.createdAt);user.updatedAt=new Date(user.updatedAt);
  const expiresAt = new Date(Math.min(actor.expiresAt ?? Date.now() + 600000, Date.now() + 600000));
  if (expiresAt.getTime() <= Date.now()) fail(401, "expired_organization_actor");
  const key = fingerprint([actor.subject, actor.application, actor.sessionKey ?? actor.subject]);
  const [session] = await rows<TrustedOrganizationSession["session"]>(sql`INSERT INTO commerce.session(user_id,token,context_key,expires_at) VALUES(${actor.id}::uuid,${randomBytes(48).toString("base64url")},${key},${expiresAt}) ON CONFLICT(context_key) DO UPDATE SET expires_at=EXCLUDED.expires_at,updated_at=now() RETURNING id,user_id AS "userId",token,expires_at AS "expiresAt",created_at AS "createdAt",updated_at AS "updatedAt",active_organization_id AS "activeOrganizationId",active_team_id AS "activeTeamId"`);
  if (!session) fail(503, "organization_context_unavailable");
  session.createdAt=new Date(session.createdAt);session.updatedAt=new Date(session.updatedAt);session.expiresAt=new Date(session.expiresAt);
  if (session.activeOrganizationId) {
    const [membership] = await rows(sql`SELECT m.role FROM commerce.member m JOIN commerce.organization o ON o.id=m.organization_id WHERE m.organization_id=${session.activeOrganizationId}::uuid AND m.user_id=${actor.id}::uuid AND o.status='active'`);
    if (!membership) session.activeOrganizationId = session.activeTeamId = null;
    else if (session.activeTeamId) {
      const [team] = await rows(sql`SELECT t.id FROM commerce.team t WHERE t.id=${session.activeTeamId}::uuid AND t.organization_id=${session.activeOrganizationId}::uuid AND t.active AND (${membership.role} IN('owner','admin') OR EXISTS(SELECT 1 FROM commerce.team_member tm WHERE tm.team_id=t.id AND tm.user_id=${actor.id}::uuid))`);
      if (!team) session.activeTeamId = null;
    }
  } else session.activeTeamId = null;
  await database.execute(sql`UPDATE commerce.session SET active_organization_id=${session.activeOrganizationId}::uuid,active_team_id=${session.activeTeamId}::uuid WHERE id=${session.id}::uuid`);
  return trusted.run({ user, session }, () => action({ user, session }));
}

export type OrganizationOperation = "createOrganization" | "listOrganizations" | "getOrganization" | "getFullOrganization" | "updateOrganization" | "getActiveMember" | "listMembers" | "createInvitation" | "acceptInvitation" | "rejectInvitation" | "cancelInvitation" | "listInvitations" | "listUserInvitations" | "getInvitation" | "setActiveOrganization" | "setActiveTeam" | "createTeam" | "updateTeam";
export async function invokeOrganization(operation: OrganizationOperation, input: { body?: Record<string, unknown>; query?: Record<string, unknown> } = {}) {
  if (!trusted.getStore()) fail(401, "organization_actor_required");
  const method = native.api[operation] as unknown as (input: unknown) => Promise<unknown>;
  try { return await method({ ...input, headers: new Headers() }); }
  catch (error) {
    if (error instanceof APIError) {
      const status = typeof error.statusCode === "number" ? error.statusCode : 400;
      fail(status, error.body?.code ?? "organization_request_rejected");
    }
    throw error;
  }
}
