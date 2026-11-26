import type { AppEvent } from "@/types/auth";
import * as orderServices from "@/services/order";
import { actor, param, page, body } from "@/utils/controller";
export async function paymentQuote(e:AppEvent){return Response.json({data:await orderServices.paymentQuote(actor(e),param(e))});}
export async function refundQuote(e:AppEvent){return Response.json({data:await orderServices.refundQuote(actor(e),param(e),param(e,'returnId'))});}
export async function failPayment(e:AppEvent){return Response.json({data:await orderServices.failPayment(param(e))});}
export async function settlePaymentRefund(e:AppEvent){return Response.json({data:await orderServices.settlePaymentRefund(param(e),paymentInput.parse(await body(e)))});}
import { formatRows, formatPage } from "@/utils/formatter";
export async function confirmOrderRefund(e: AppEvent) {
  return Response.json(
    {
      data: formatRows(
        await orderServices.confirmOrderRefund(
          param(e),
          refundInput.parse(await body(e)),
        ),
      ),
    },
    { status: 200 },
  );
}
import {
  checkoutInput,
  versionInput,
  paymentInput,
  returnInput,
  returnDecisionInput,
  refundInput,
} from "@/schemas/commerce";
export async function checkout(e: AppEvent) {
  const result = await orderServices.checkout(
    actor(e),
    checkoutInput.parse(await body(e)),
  );
  return Response.json({ data: formatRows(result) }, { status: 201 });
}
export async function getOrder(e: AppEvent) {
  const result = await orderServices.getOrder(actor(e), param(e));
  return Response.json({ data: formatRows(result) }, { status: 200 });
}
export async function listOrder(e: AppEvent) {
  const result = await orderServices.listOrder(actor(e), page(e));
  return Response.json(formatPage(result, page(e)), { status: 200 });
}
export async function listMerchantOrder(e: AppEvent) {
  const result = await orderServices.listMerchantOrder(
    actor(e),
    param(e, "merchantId"),
    page(e),
  );
  return Response.json(formatPage(result, page(e)), { status: 200 });
}
export async function cancelOrder(e: AppEvent) {
  const result = await orderServices.cancelOrder(
    actor(e),
    param(e),
    versionInput.parse(await body(e)).version,
  );
  return Response.json({ data: formatRows(result) }, { status: 200 });
}
export async function confirmPayment(e: AppEvent) {
  const result = await orderServices.confirmPayment(
    param(e),
    paymentInput.parse(await body(e)),
  );
  return Response.json({ data: formatRows(result) }, { status: 200 });
}
export async function createReturn(e: AppEvent) {
  const result = await orderServices.createReturn(
    actor(e),
    param(e),
    returnInput.parse(await body(e)),
  );
  return Response.json({ data: formatRows(result) }, { status: 201 });
}
export async function decideReturn(e: AppEvent) {
  const result = await orderServices.decideReturn(
    actor(e),
    param(e),
    returnDecisionInput.parse(await body(e)),
  );
  return Response.json({ data: formatRows(result) }, { status: 200 });
}
export async function confirmRefund(e: AppEvent) {
  const result = await orderServices.confirmRefund(
    param(e),
    refundInput.parse(await body(e)),
  );
  return Response.json({ data: formatRows(result) }, { status: 200 });
}
