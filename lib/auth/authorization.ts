import {
  commerceGrantInput,
  type CommerceGrant,
} from "@/schemas/authorization";
import { fail } from "@/lib/errors";
export function parseCommerceGrants(
  value: unknown,
  resource: string,
): CommerceGrant[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 2000)
    fail(401, "invalid_authorization_details");
  const grants: CommerceGrant[] = [];
  for (const item of value) {
    if (
      !item ||
      typeof item !== "object" ||
      (item as { type?: unknown }).type !== "commerce"
    )
      continue;
    const p = commerceGrantInput.safeParse(item);
    if (!p.success) fail(401, "invalid_commerce_authorization");
    if (p.data.locations.includes(resource))
      grants.push({
        organizationId: p.data.organization_id,
        teamId: p.data.team_id,
        actions: p.data.actions,
      });
  }
  return grants;
}
export function permitted(grant: CommerceGrant, actions: readonly string[]) {
  return (
    grant.actions.includes("*") ||
    actions.some((action) => grant.actions.includes(action))
  );
}
export function permissionActions(
  capabilities: readonly string[],
  mode: "read" | "write",
) {
  return capabilities.length
    ? capabilities.map((value) =>
        value === "read" || value === "manage" || value.includes(":")
          ? value
          : (value === "support" ? "order" : value) + ":" + mode,
      )
    : ["manage"];
}
export function assertExternalPermission(
  grants: readonly CommerceGrant[],
  organizationId: string,
  teamId: string | undefined,
  actions: readonly string[],
) {
  if (
    !grants.some(
      (g) =>
        g.organizationId === organizationId &&
        (!g.teamId || g.teamId === teamId) &&
        permitted(g, actions),
    )
  )
    fail(403, "sso_authorization_required");
}
