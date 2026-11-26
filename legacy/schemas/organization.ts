import { z } from "@gorth-com/structure/cores/zod";
import { uuid, pageInput } from "@/schemas/commerce";
import { storeRoles } from "@/schemas/membership";
const name = z.string().trim().min(1).max(200);
const slug = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(100);
const metadata = z
  .record(
    z.string().max(64),
    z.union([z.string().max(1000), z.number().finite(), z.boolean(), z.null()]),
  )
  .refine((value) => JSON.stringify(value).length <= 10000);
export const organizationIdInput = z.object({ organizationId: uuid }).strict();
export const organizationListInput = organizationIdInput.extend({
  limit: pageInput.shape.limit,
  offset: pageInput.shape.offset,
  searchValue: z.string().trim().max(200).optional(),
});
export const teamMemberQuery = pageInput.extend({ teamId: uuid });
export const teamMemberIdentityInput = z
  .object({ teamId: uuid, userId: uuid })
  .strict();
export const organizationCreateInput = z
  .object({
    name,
    slug,
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .default("VND"),
    businessKind: z.enum(["retail", "restaurant"]).optional(),
    logo: z.url().max(2048).nullable().optional(),
    metadata: metadata.optional(),
  })
  .strict();
export const organizationUpdateInput = organizationIdInput.extend({
  data: z
    .object({
      name: name.optional(),
      slug: slug.optional(),
      logo: z.url().max(2048).nullable().optional(),
      metadata: metadata.optional(),
    })
    .strict()
    .refine((value) => Object.keys(value).length > 0),
});
export const teamCreateInput = organizationIdInput.extend({
  name,
  code: z
    .string()
    .regex(/^[a-z0-9-]{1,64}$/)
    .optional(),
});
export const teamUpdateInput = organizationIdInput.extend({
  teamId: uuid,
  data: z.object({ name }).strict(),
});
export const activeOrganizationInput = z
  .object({ organizationId: uuid.nullable() })
  .strict();
export const activeTeamInput = z.object({ teamId: uuid.nullable() }).strict();
export const invitationInput = organizationIdInput.extend({
  email: z
    .email()
    .max(255)
    .transform((value) => value.toLowerCase()),
  teamId: uuid.optional(),
  role: z.literal("member").default("member"),
});
export const invitationIdInput = z.object({ invitationId: uuid }).strict();
export const orgMemberRoleInput = organizationIdInput.extend({
  memberId: uuid,
  role: z.enum(["admin", "member"]),
});
export const orgMemberRemoveInput = organizationIdInput.extend({
  memberId: uuid,
});
export const teamMemberInput = z
  .object({
    teamId: uuid,
    userId: uuid,
    role: z.enum(storeRoles).nullable().default("member"),
  })
  .strict();
export const transferOwnershipInput = organizationIdInput.extend({
  memberId: uuid,
});
