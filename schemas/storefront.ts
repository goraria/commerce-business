import { z } from "@gorth-com/structure/cores/zod";
import { businessKinds } from "@/utils/constant";
export const businessKind = z.enum(businessKinds).optional();
export const publicStoreIds = z
  .string()
  .max(4000)
  .transform((v) => v.split(",").filter(Boolean))
  .pipe(z.array(z.uuid()).max(100))
  .optional();
export const storefrontQuery = z.object({
  business: businessKind,
  ids: z
    .string()
    .max(8000)
    .transform((v) => v.split(",").filter(Boolean))
    .pipe(z.array(z.uuid()).max(200))
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(24),
  offset: z.coerce.number().int().min(0).max(10000).default(0),
  query: z.string().max(160).default(""),
  category: z
    .string()
    .regex(/^[a-z0-9-]{1,180}$/)
    .optional(),
  store: z
    .string()
    .regex(/^[a-z0-9-]{1,180}$/)
    .optional(),
  sort: z
    .enum(["newest", "popular", "price_asc", "price_desc"])
    .default("newest"),
  minPrice: z.coerce.number().nonnegative().optional(),
  maxPrice: z.coerce.number().nonnegative().optional(),
});
export const storefrontItem = z
  .object({
    listingVariantId: z.uuid(),
    storeId: z.uuid(),
    quantity: z.number().int().min(1).max(99),
    choices: z.record(z.string(), z.array(z.string())).default({}),
  })
  .strict();
export const storefrontQuote = z
  .object({
    shippingAddressId: z.uuid().nullable().default(null),
    delivery: z.enum(["delivery", "pickup"]).default("delivery"),
  })
  .strict()
  .refine(
    (p) => p.delivery === "pickup" || p.shippingAddressId !== null,
    "Delivery requires an address",
  );
export const storefrontCheckout = z
  .object({
    shippingAddressId: z.uuid().nullable().default(null),
    delivery: z.enum(["delivery", "pickup"]).default("delivery"),
    expectedTotalMinor: z.number().int().nonnegative(),
    version: z.number().int().positive(),
    idempotencyKey: z.string().min(8).max(100),
    note: z.string().max(1000).nullable().optional(),
  })
  .strict()
  .refine(
    (p) => p.delivery === "pickup" || p.shippingAddressId !== null,
    "Delivery requires an address",
  );
