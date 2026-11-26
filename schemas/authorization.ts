import { z } from "@gorth-com/structure/cores/zod";
export const commerceActions = [
  "*",
  "read",
  "manage",
  "profile:read",
  "catalog:read",
  "catalog:write",
  "inventory:read",
  "inventory:write",
  "order:read",
  "order:write",
  "fulfillment:read",
  "fulfillment:write",
  "finance:read",
  "finance:write",
] as const;
export const commerceGrantInput = z
  .object({
    type: z.literal("commerce"),
    locations: z.array(z.url()).min(1).max(5),
    organization_id: z.uuid(),
    team_id: z.uuid().optional(),
    actions: z.array(z.enum(commerceActions)).min(1).max(20),
  })
  .strict();
export interface CommerceGrant {
  organizationId: string;
  teamId?: string;
  actions: readonly string[];
}
export const merchantIdentityInput = z
  .object({ ssoOrganizationId: z.uuid() })
  .strict();
export const storeIdentityInput = z.object({ ssoTeamId: z.uuid() }).strict();
