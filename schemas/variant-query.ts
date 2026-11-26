import { z } from "@gorth-com/structure/cores/zod";
export const variantQuery = z
  .object({
    ids: z
      .string()
      .max(8000)
      .transform((v) => v.split(","))
      .pipe(z.array(z.uuid()).min(1).max(201)),
  })
  .strict();
