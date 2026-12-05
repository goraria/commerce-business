import { z } from "@gorth-com/structure/cores/zod";
import type { BusinessKind } from "@/utils/constant";

export const recipientResponse = z.object({
  recipients: z
    .array(
      z.object({
        subject: z.uuid(),
        name: z.string().max(255),
        email: z.email().max(255),
      }),
    )
    .max(1000),
});
export const machineTokenResponse = z.object({
  access_token: z.string().min(1),
  token_type: z.string().regex(/^bearer$/i),
  expires_in: z.number().int().positive().max(600),
});
export interface OutboxEvent {
  id: string;
  merchant_id: string;
  resource_id: string;
  type: string;
  lease_id: string;
}
export interface OutboxDelivery {
  id: string;
  target: "notify" | "discovery";
  application: Exclude<BusinessKind, "retail"> | "marketplace";
  payload: Record<string, unknown>;
}
