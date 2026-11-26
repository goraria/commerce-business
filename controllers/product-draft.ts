import type { ApiContext } from "@/types/auth";
import { actor, param, body } from "@/utils/controller";
import { productDraftInput } from "@/schemas/product-draft";
import { rawCreateProductDraft as createProductDraftServices } from "@/models/product"
export async function actCreateProductDraft(e: ApiContext) {
  return e.json(
    {
      data: await createProductDraftServices(
        actor(e),
        param(e, "merchantId"),
        productDraftInput.parse(await body(e)),
        e.req.raw.headers.get("authorization")!.slice(7),
      ),
    },
    { status: 201 },
  );
}
