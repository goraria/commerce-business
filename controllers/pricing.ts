import type { Event } from "@/modules/utils/interface";
import * as pricingServices from "@/services/pricing";
import { actor, param, page, body } from "@/utils/controller";
import { formatRows, formatPage } from "@/utils/formatter";
import { taxInput, promotionInput } from "@/schemas/commerce";
export async function actEditTax(e: Event) {
  return e.json(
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
export async function actEditPromotion(e: Event) {
  return e.json(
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
export async function actCreateTax(e: Event) {
  const result = await pricingServices.createTax(
    actor(e),
    param(e, "merchantId"),
    taxInput.parse(await body(e)),
  );
  return e.json({ data: formatRows(result) }, { status: 201 });
}
export async function actListTax(e: Event) {
  const result = await pricingServices.listTax(
    actor(e),
    param(e, "merchantId"),
    page(e),
  );
  return e.json(formatPage(result, page(e)), { status: 200 });
}
export async function actCreatePromotion(e: Event) {
  const result = await pricingServices.createPromotion(
    actor(e),
    param(e, "merchantId"),
    promotionInput.parse(await body(e)),
  );
  return e.json({ data: formatRows(result) }, { status: 201 });
}
export async function actListPromotion(e: Event) {
  const result = await pricingServices.listPromotion(
    actor(e),
    param(e, "merchantId"),
    page(e),
  );
  return e.json(formatPage(result, page(e)), { status: 200 });
}
