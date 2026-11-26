import type { ApiContext } from "@/types/auth";
import * as fulfillmentServices from "@/models/fulfillment";
import { actor, param, page, body } from "@/utils/controller";
import { formatRows, formatPage } from "@/utils/formatter";
import { fulfillmentInput, trackingInput } from "@/schemas/commerce";
export async function actCreateFulfillment(e: ApiContext) {
  const result = await fulfillmentServices.rawCreateFulfillment(
    actor(e),
    param(e),
    fulfillmentInput.parse(await body(e)),
  );
  return e.json({ data: formatRows(result) }, { status: 201 });
}
export async function actUpdateTracking(e: ApiContext) {
  const result = await fulfillmentServices.rawUpdateTracking(
    actor(e),
    param(e),
    trackingInput.parse(await body(e)),
  );
  return e.json({ data: formatRows(result) }, { status: 200 });
}
