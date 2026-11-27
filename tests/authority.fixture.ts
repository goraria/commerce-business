// Test-only SSO authority. Never imported by production code. Existing commercial
// scenarios use this adapter to supply external IDs and simulate upstream grants.
import * as actual from "@/models/merchant-profile";
import * as originalSchemas from "@/schemas/commerce";
import type { Actor } from "@/utils/interface";
const people = new Map<string, Actor>(),
  orgs = new Map<string, string>(),
  stores = new Map<string, string>();
const actions: Record<string, string[]> = {
  viewer: ["read"],
  finance: ["profile:read", "order:read", "finance:read", "finance:write"],
  inventory: ["profile:read", "inventory:read", "inventory:write"],
  staff: ["profile:read", "order:read", "fulfillment:write"],
  manager: ["*"],
  member: [],
};
const sentinel = "00000000-0000-4000-8000-000000000001";
function setGrant(
  a: Actor,
  org: string,
  team: string | undefined,
  values: string[],
) {
  a.grants = [
    ...(a.grants ?? []).filter(
      (g) => g.organizationId !== org || g.teamId !== team,
    ),
    ...(values.length
      ? [{ organizationId: org, teamId: team, actions: values }]
      : []),
  ];
}
export const authority = {
  register(...actors: Actor[]) {
    for (const a of actors) people.set(a.id, a);
  },
  organization(id: string) {
    return orgs.get(id)!;
  },
  team(id: string) {
    return stores.get(id)!;
  },
  response(subject: string, audience: string) {
    const a = [...people.values()].find((a) => a.subject === subject);
    return {
      subject,
      audience,
      authorization_details: (a?.grants ?? []).map((g) => ({
        type: "commerce",
        locations: [audience],
        organization_id: g.organizationId,
        ...(g.teamId ? { team_id: g.teamId } : {}),
        actions: g.actions,
      })),
    };
  },
};
export const schemas = {
  ...originalSchemas,
  merchantInput: {
    parse(p: Record<string, unknown>) {
      return originalSchemas.merchantInput.parse({
        ssoOrganizationId: crypto.randomUUID(),
        ...p,
      });
    },
  },
  storeInput: {
    parse(p: Record<string, unknown>) {
      return originalSchemas.storeInput.parse({ ssoTeamId: sentinel, ...p });
    },
  },
};
export const merchant = {
  ...actual,
  async createMerchant(a: Actor, p: Record<string, any>) {
    people.set(a.id, a);
    const org = p.ssoOrganizationId ?? crypto.randomUUID();
    setGrant(a, org, undefined, ["*"]);
    const row = await actual.rawCreateMerchant(a, {
      ...p,
      ssoOrganizationId: org,
    } as any);
    orgs.set(String(row!.id), org);
    return row;
  },
  async editMerchant(a: Actor, id: string, p: Record<string, any>) {
    return actual.rawEditMerchant(a, id, {
      ...p,
      ssoOrganizationId: orgs.get(id),
    } as any);
  },
  async createStore(a: Actor, id: string, p: Record<string, any>) {
    const team =
        !p.ssoTeamId || p.ssoTeamId === sentinel
          ? crypto.randomUUID()
          : p.ssoTeamId,
      org = orgs.get(id)!;
    if (
      (a.grants ?? []).some(
        (g) => g.organizationId === org && !g.teamId && g.actions.includes("*"),
      )
    )
      setGrant(a, org, team, ["manage"]);
    const row = await actual.rawCreateStore(a, id, {
      ...p,
      ssoTeamId: team,
    } as any);
    stores.set(String(row!.id), team);
    return row;
  },
  async editStore(a: Actor, m: string, id: string, p: Record<string, any>) {
    return actual.rawEditStore(a, m, id, {
      ...p,
      ssoTeamId: stores.get(id),
    } as any);
  },
  async setMember(
    _caller: Actor,
    m: string,
    p: { userId: string; role: string | null },
  ) {
    const a = people.get(p.userId)!;
    const org = orgs.get(m)!;
    a.grants = (a.grants ?? []).filter((g) => g.organizationId !== org);
    if (p.role === "admin") setGrant(a, org, undefined, ["*"]);
    return { saved: true };
  },
};
export const storeMembership = {
  async setStoreMember(
    _caller: Actor,
    m: string,
    id: string,
    p: { userId: string; role: string | null },
  ) {
    const a = people.get(p.userId)!;
    setGrant(
      a,
      orgs.get(m)!,
      stores.get(id)!,
      p.role ? (actions[p.role] ?? []) : [],
    );
    return { saved: true };
  },
};
