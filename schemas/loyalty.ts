import { z } from "@gorth-com/structure/cores/zod";
export const loyaltyProgramInput = z
  .object({
    name: z.string().trim().min(1).max(200),
    spendMinorPerPoint: z.number().int().min(1).max(1e12),
    rewardPoints: z.number().int().min(1).max(1e9),
    rewardLabel: z.string().trim().min(1).max(300),
    active: z.boolean().default(true),
    version: z.number().int().positive().optional(),
  })
  .strict();
export const loyaltyRedeemInput = z
  .object({ idempotencyKey: z.string().min(8).max(100) })
  .strict();
export const loyaltyRewardInput = z
  .object({
    version: z.number().int().positive(),
    status: z.enum(["fulfilled", "cancelled"]),
  })
  .strict();
