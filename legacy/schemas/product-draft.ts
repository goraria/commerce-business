import { z } from "@gorth-com/structure/cores/zod";
import { uuid, minor } from "@/schemas/commerce";
export const productDraftInput = z
  .object({
    id: uuid,
    storeId: uuid,
    warehouseId: uuid.nullable(),
    categoryId: uuid.nullable(),
    title: z.string().trim().min(1).max(200),
    description: z.string().max(10000),
    kind: z.enum(["physical", "digital", "service"]),
    priceMinor: minor,
    sku: z.string().trim().min(1).max(100),
    stock: z.number().int().min(0).max(1000000),
    status: z.enum(["draft", "active"]),
    mediaAssetIds: z.array(uuid).max(24),
  })
  .strict()
  .refine(
    (p) => p.stock === 0 || (p.kind === "physical" && p.warehouseId !== null),
    "Stock requires a physical variant and warehouse",
  )
  .refine(
    (p) => p.status !== "active" || p.mediaAssetIds.length > 0,
    "An active storefront product requires an image",
  );
