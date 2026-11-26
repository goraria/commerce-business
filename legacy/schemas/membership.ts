import { z } from "@gorth-com/structure/cores/zod";
import { pageInput, uuid } from "@/schemas/commerce";
export const storeRoles = [
  "member",
  "manager",
  "staff",
  "catalog",
  "inventory",
  "fulfillment",
  "finance",
  "support",
  "viewer",
] as const;
export const storeMemberInput = z
  .object({ userId: uuid, role: z.enum(storeRoles).nullable() })
  .strict();
export const storeMemberQuery = pageInput;
export const storeAccessQuery = z
  .object({
    permission: z
      .enum([
        "read",
        "manage",
        "member",
        "inventory",
        "fulfillment",
        "finance",
        "catalog",
      ])
      .default("read"),
  })
  .strict();
export const storeCapabilities: Record<
  z.infer<typeof storeAccessQuery>["permission"],
  string[]
> = {
  read: [...storeRoles],
  manage: [],
  member: [],
  inventory: ["inventory"],
  fulfillment: ["fulfillment", "staff"],
  finance: ["finance"],
  catalog: ["catalog"],
};
