import type { AppEvent } from "@/types/auth";
import * as fulfillmentServices from "@/services/fulfillment";
import { actor, param, page, body } from "@/utils/controller";
import { formatRows, formatPage } from "@/utils/formatter";
import { fulfillmentInput, trackingInput } from "@/schemas/commerce";
export async function createFulfillment(e: AppEvent) {
  const result = await fulfillmentServices.createFulfillment(
    actor(e),
    param(e),
    fulfillmentInput.parse(await body(e)),
  );
  return Response.json({ data: formatRows(result) }, { status: 201 });
}
export async function updateTracking(e: AppEvent) {
  const result = await fulfillmentServices.updateTracking(
    actor(e),
    param(e),
    trackingInput.parse(await body(e)),
  );
  return Response.json({ data: formatRows(result) }, { status: 200 });
}
