import { z } from "@gorth-com/structure/cores/zod";
import { uuid, minor } from "@/schemas/commerce";
export const supplierInput = z
  .object({
    name: z.string().trim().min(1).max(200),
    contact: z.string().max(200).default(""),
    email: z.email().nullable().default(null),
    phone: z.string().max(50).nullable().default(null),
    address: z.string().max(1000).default(""),
    active: z.boolean().default(true),
  })
  .strict();
export const supplierEdit = supplierInput.extend({
  version: z.number().int().positive(),
});
export const purchaseInput = z
  .object({
    supplierId: uuid,
    warehouseId: uuid,
    note: z.string().max(2000).default(""),
    idempotencyKey: z.string().min(8).max(100),
    items: z
      .array(
        z
          .object({
            variantId: uuid,
            quantity: z.number().int().min(1).max(1000000),
            unitCostMinor: minor,
          })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .strict()
  .refine(
    (p) => new Set(p.items.map((i) => i.variantId)).size === p.items.length,
    "Duplicate variant",
  )
  .refine(
    (p) =>
      p.items.reduce((n, i) => n + i.quantity * i.unitCostMinor, 0) <= 1e12,
    "Purchase too large",
  );
export const purchaseState = z
  .object({
    version: z.number().int().positive(),
    status: z.enum(["sent", "received", "cancelled"]),
  })
  .strict();
export const transferInput = z
  .object({
    fromWarehouseId: uuid,
    toWarehouseId: uuid,
    variantId: uuid,
    quantity: z.number().int().min(1).max(1000000),
    reason: z.string().trim().min(1).max(300),
    idempotencyKey: z.string().min(8).max(80),
  })
  .strict()
  .refine(
    (p) => p.fromWarehouseId !== p.toWarehouseId,
    "Choose distinct warehouses",
  );
export const procurementResource = z.enum(["supplier", "purchase"]);
