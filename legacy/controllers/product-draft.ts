import type { AppEvent } from "@/types/auth";
import { actor, param, body } from "@/utils/controller";
import { productDraftInput } from "@/schemas/product-draft";
import { createProductDraft as createProductDraftServices } from "@/services/product-draft";
export async function createProductDraft(e: AppEvent) {
  return Response.json(
    {
      data: await createProductDraftServices(
        actor(e),
        param(e, "merchantId"),
        productDraftInput.parse(await body(e)),
        e.req.headers.get("authorization")!.slice(7),
      ),
    },
    { status: 201 },
  );
}
