import { z } from "@gorth-com/structure/cores/zod";
import { businessKinds } from "@/utils/constant";
export const uuid = z.uuid();
export const minor = z.number().int().min(0).max(1_000_000_000_000);
export const quantity = z.number().int().min(1).max(10000);
const name = z.string().trim().min(1).max(200);
export const pageInput = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(20),
    offset: z.coerce.number().int().min(0).max(10000).default(0),
    q: z.string().trim().max(200).default(""),
  })
  .strict();
export const merchantInput = z
  .object({
    ssoOrganizationId: uuid,
    name,
    currency: z.string().regex(/^[A-Z]{3}$/),
    businessKind: z.enum(businessKinds).optional(),
  })
  .strict();
export const merchantListInput = z
  .object({ organizationId: uuid.optional(), merchantId: uuid.optional() })
  .strict();
export const scopedPageInput = pageInput.extend({
  storeId: uuid.optional(),
  teamId: uuid.optional(),
});
export const storeInput = z
  .object({
    ssoTeamId: uuid,
    businessKind: z.enum(businessKinds).optional(),
    name,
    code: z.string().regex(/^[a-z0-9-]{1,64}$/),
    address: z.record(z.string().max(40), z.string().max(300)).default({}),
    deliveryFeeMinor: minor.default(0),
  })
  .strict();
export const customerInput = z
  .object({
    phone: z.string().max(40).nullable().default(null),
    preferences: z
      .object({
        locale: z.string().max(16).optional(),
        marketing: z.boolean().optional(),
      })
      .strict()
      .default({}),
  })
  .strict();
export const addressInput = z
  .object({
    recipient: name,
    phone: z.string().min(3).max(40),
    line1: z.string().min(1).max(400),
    city: name,
    country: z.string().regex(/^[A-Z]{2}$/),
    postalCode: z.string().max(30).nullable().default(null),
    isDefault: z.boolean().default(false),
  })
  .strict();
export const categoryInput = z
  .object({
    name,
    slug: z.string().regex(/^[a-z0-9-]{1,100}$/),
    parentId: uuid.nullable().default(null),
  })
  .strict();
export const attributeInput = z
  .object({
    code: z.string().regex(/^[a-z0-9_]{1,64}$/),
    name,
    kind: z.enum(["text", "number", "boolean", "choice"]),
    choices: z.array(name).max(100).default([]),
  })
  .strict()
  .refine(
    (p) => p.kind !== "choice" || p.choices.length > 0,
    "Choice attribute requires options",
  );
const group = z
  .object({
    code: z.string().regex(/^[a-z0-9_]{1,50}$/),
    min: z.number().int().min(0).max(20),
    max: z.number().int().min(1).max(20),
    choices: z
      .array(z.object({ code: name, priceMinor: minor }).strict())
      .min(1)
      .max(30),
  })
  .strict()
  .refine(
    (p) =>
      p.min <= p.max &&
      p.max <= p.choices.length &&
      new Set(p.choices.map((c) => c.code)).size === p.choices.length,
    "Invalid option group",
  );
export const productInput = z
  .object({
    categoryId: uuid.nullable().default(null),
    title: name,
    description: z.string().max(10000).default(""),
    kind: z.enum(["physical", "digital", "service"]),
    mediaAssetIds: z.array(uuid).max(24).default([]),
    optionGroups: z.array(group).max(10).default([]),
  })
  .strict()
  .refine(
    (p) =>
      new Set(p.optionGroups.map((g) => g.code)).size === p.optionGroups.length,
    "Duplicate option group",
  );
export const productEditInput = z
  .object({
    version: z.number().int().positive(),
    categoryId: uuid.nullable().optional(),
    title: name.optional(),
    description: z.string().max(10000).optional(),
    kind: z.enum(["physical", "digital", "service"]).optional(),
    mediaAssetIds: z.array(uuid).max(24).optional(),
    optionGroups: z.array(group).max(10).optional(),
    status: z.enum(["draft", "active", "archived"]).optional(),
  })
  .strict()
  .refine(
    (p) =>
      !p.optionGroups ||
      new Set(p.optionGroups.map((g) => g.code)).size === p.optionGroups.length,
    "Duplicate option group",
  );
export const variantInput = z
  .object({
    productId: uuid,
    sku: z.string().trim().min(1).max(100),
    title: name,
    priceMinor: minor,
    stockManaged: z.boolean().default(true),
    attributes: z
      .record(
        z.string().max(64),
        z.union([z.string().max(200), z.number().finite(), z.boolean()]),
      )
      .default({}),
  })
  .strict();
export const variantEditInput = z
  .object({
    version: z.number().int().positive(),
    priceMinor: minor.optional(),
    active: z.boolean().optional(),
  })
  .strict();
export const warehouseInput = z.object({ storeId: uuid, name }).strict();
export const stockInput = z
  .object({
    warehouseId: uuid,
    variantId: uuid,
    quantity: z
      .number()
      .int()
      .min(-1_000_000)
      .max(1_000_000)
      .refine((n) => n !== 0),
    reason: z.string().min(1).max(300),
    idempotencyKey: z.string().min(8).max(100),
  })
  .strict();
export const taxInput = z
  .object({
    name,
    country: z.string().regex(/^[A-Z]{2}$/),
    basisPoints: z.number().int().min(0).max(10000),
    inclusive: z.boolean().default(false),
    active: z.boolean().default(true),
  })
  .strict();
export const promotionInput = z
  .object({
    name,
    code: z
      .string()
      .regex(/^[A-Z0-9_-]{3,40}$/)
      .nullable()
      .default(null),
    kind: z.enum(["fixed", "percent"]),
    amount: minor,
    minSubtotalMinor: minor.default(0),
    maxDiscountMinor: minor.nullable().default(null),
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
    limit: z.number().int().positive().max(10000000).nullable().default(null),
    perCustomerLimit: z.number().int().positive().max(10000).default(1),
  })
  .strict()
  .refine(
    (p) =>
      new Date(p.startsAt) < new Date(p.endsAt) &&
      (p.kind !== "percent" || p.amount <= 10000),
    "Invalid promotion interval or percentage",
  );
export const cartInput = z.object({ storeId: uuid }).strict();
export const cartItemInput = z
  .object({
    version: z.number().int().positive(),
    variantId: uuid,
    quantity,
    choices: z
      .record(z.string().max(50), z.array(z.string().max(200)).max(20))
      .default({}),
  })
  .strict();
export const cartRemoveInput = z
  .object({ version: z.number().int().positive() })
  .strict();
export const quoteInput = z
  .object({
    cartId: uuid,
    addressId: uuid.nullable().default(null),
    delivery: z.enum(["delivery", "pickup"]),
    voucher: z.string().max(40).optional(),
  })
  .strict();
export const checkoutInput = quoteInput
  .extend({
    version: z.number().int().positive(),
    expectedTotalMinor: minor,
    idempotencyKey: z.string().min(8).max(100),
    note: z.string().max(1000).nullable().default(null),
  })
  .strict();
export const paymentInput = z
  .object({
    externalId: z.string().trim().min(1).max(200),
    eventId: z.string().trim().min(1).max(200),
    amountMinor: minor,
    currency: z.string().regex(/^[A-Z]{3}$/),
  })
  .strict();
export const versionInput = z
  .object({ version: z.number().int().positive() })
  .strict();
export const fulfillmentInput = z
  .object({
    items: z
      .array(z.object({ itemId: uuid, quantity }).strict())
      .min(1)
      .max(100),
    carrier: z.string().max(100).optional(),
    trackingCode: z.string().max(200).optional(),
  })
  .strict()
  .refine(
    (p) => new Set(p.items.map((i) => i.itemId)).size === p.items.length,
    "Duplicate items",
  );
export const trackingInput = z
  .object({
    version: z.number().int().positive(),
    status: z.enum(["shipped", "delivered", "cancelled"]),
    carrier: z.string().max(100).optional(),
    trackingCode: z.string().max(200).optional(),
  })
  .strict();
export const returnInput = z
  .object({ itemId: uuid, quantity, reason: z.string().min(3).max(1000) })
  .strict();
export const returnDecisionInput = z
  .object({
    version: z.number().int().positive(),
    status: z.enum(["approved", "rejected", "received"]),
  })
  .strict();
export const refundInput = z
  .object({
    externalId: z.string().trim().min(1).max(200),
    amountMinor: minor,
    currency: z.string().regex(/^[A-Z]{3}$/),
  })
  .strict();
export const ssoProfileInput = z.object({
  sub: z.string().min(1).max(255),
  email: z.string().max(255),
  email_verified: z.boolean().optional().default(false),
  name: z.string().max(255).nullable().optional(),
  status: z.enum(["active", "inactive", "suspended", "deleted"]),
});
export const stateInput = z.object({ active: z.boolean() }).strict();
export const eventAckInput = z.object({ leaseId: uuid }).strict();
export const stateResourceInput = z.enum([
  "store",
  "warehouse",
  "tax",
  "promotion",
  "category",
]);
