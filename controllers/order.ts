import type { Event } from "@/modules/utils/interface";
import * as orderServices from "@/models/order";
import { actor, param, page, body } from "@/utils/controller";
export async function actPaymentQuote(e:Event){return e.json({data:await orderServices.rawPaymentQuote(actor(e),param(e))});}
export async function actRefundQuote(e:Event){return e.json({data:await orderServices.rawRefundQuote(actor(e),param(e),param(e,'returnId'))});}
export async function actFailPayment(e:Event){return e.json({data:await orderServices.rawFailPayment(param(e))});}
export async function actSettlePaymentRefund(e:Event){return e.json({data:await orderServices.rawSettlePaymentRefund(param(e),paymentInput.parse(await body(e)))});}
import { formatRows, formatPage } from "@/utils/formatter";
export async function actConfirmOrderRefund(e: Event) {
  return e.json(
    {
      data: formatRows(
        await orderServices.rawConfirmOrderRefund(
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
export async function actCheckout(e: Event) {
  const result = await orderServices.rawCheckout(
    actor(e),
    checkoutInput.parse(await body(e)),
  );
  return e.json({ data: formatRows(result) }, { status: 201 });
}
export async function actGetOrder(e: Event) {
  const result = await orderServices.rawGetOrder(actor(e), param(e));
  return e.json({ data: formatRows(result) }, { status: 200 });
}
export async function actListOrder(e: Event) {
  const result = await orderServices.rawListOrder(actor(e), page(e));
  return e.json(formatPage(result, page(e)), { status: 200 });
}
export async function actListMerchantOrder(e: Event) {
  const result = await orderServices.rawListMerchantOrder(
    actor(e),
    param(e, "merchantId"),
    page(e),
  );
  return e.json(formatPage(result, page(e)), { status: 200 });
}
export async function actCancelOrder(e: Event) {
  const result = await orderServices.rawCancelOrder(
    actor(e),
    param(e),
    versionInput.parse(await body(e)).version,
  );
  return e.json({ data: formatRows(result) }, { status: 200 });
}
export async function actConfirmPayment(e: Event) {
  const result = await orderServices.rawConfirmPayment(
    param(e),
    paymentInput.parse(await body(e)),
  );
  return e.json({ data: formatRows(result) }, { status: 200 });
}
export async function actCreateReturn(e: Event) {
  const result = await orderServices.rawCreateReturn(
    actor(e),
    param(e),
    returnInput.parse(await body(e)),
  );
  return e.json({ data: formatRows(result) }, { status: 201 });
}
export async function actDecideReturn(e: Event) {
  const result = await orderServices.rawDecideReturn(
    actor(e),
    param(e),
    returnDecisionInput.parse(await body(e)),
  );
  return e.json({ data: formatRows(result) }, { status: 200 });
}
export async function actConfirmRefund(e: Event) {
  const result = await orderServices.rawConfirmRefund(
    param(e),
    refundInput.parse(await body(e)),
  );
  return e.json({ data: formatRows(result) }, { status: 200 });
}
