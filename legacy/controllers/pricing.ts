import type { AppEvent } from "@/types/auth";
import * as pricingServices from "@/services/pricing";
import { actor, param, page, body } from "@/utils/controller";
import { formatRows, formatPage } from "@/utils/formatter";
import { taxInput, promotionInput } from "@/schemas/commerce";
export async function editTax(e: AppEvent) {
  return Response.json(
    {
      data: formatRows(
        await pricingServices.editTax(
          actor(e),
          param(e, "merchantId"),
          param(e),
          taxInput.parse(await body(e)),
        ),
      ),
    },
    { status: 200 },
  );
}
export async function editPromotion(e: AppEvent) {
  return Response.json(
    {
      data: formatRows(
        await pricingServices.editPromotion(
          actor(e),
          param(e, "merchantId"),
          param(e),
          promotionInput.parse(await body(e)),
        ),
      ),
    },
    { status: 200 },
  );
}
export async function createTax(e: AppEvent) {
  const result = await pricingServices.createTax(
    actor(e),
    param(e, "merchantId"),
    taxInput.parse(await body(e)),
  );
  return Response.json({ data: formatRows(result) }, { status: 201 });
}
export async function listTax(e: AppEvent) {
  const result = await pricingServices.listTax(
    actor(e),
    param(e, "merchantId"),
    page(e),
  );
  return Response.json(formatPage(result, page(e)), { status: 200 });
}
export async function createPromotion(e: AppEvent) {
  const result = await pricingServices.createPromotion(
    actor(e),
    param(e, "merchantId"),
    promotionInput.parse(await body(e)),
  );
  return Response.json({ data: formatRows(result) }, { status: 201 });
}
export async function listPromotion(e: AppEvent) {
  const result = await pricingServices.listPromotion(
    actor(e),
    param(e, "merchantId"),
    page(e),
  );
  return Response.json(formatPage(result, page(e)), { status: 200 });
}
