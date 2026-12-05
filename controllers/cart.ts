import type { Event } from "@/modules/utils/interface";
import * as cartServices from "@/models/cart";
import { actor, param, page, body } from "@/utils/controller";
import { formatRows, formatPage } from "@/utils/formatter";
import {
  cartInput,
  cartItemInput,
  cartRemoveInput,
  quoteInput,
} from "@/schemas/commerce";
export async function actUpdateCartItem(e: Event) {
  return e.json(
    {
      data: formatRows(
        await cartServices.rawUpdateCartItem(
          actor(e),
          param(e),
          param(e, "itemId"),
          cartItemInput.parse(await body(e)),
        ),
      ),
    },
    { status: 200 },
  );
}
export async function actCreateCart(e: Event) {
  const result = await cartServices.rawCreateCart(
    actor(e),
    param(e, "merchantId"),
    cartInput.parse(await body(e)),
  );
  return e.json({ data: formatRows(result) }, { status: 201 });
}
export async function actGetCart(e: Event) {
  const result = await cartServices.rawGetCart(actor(e), param(e));
  return e.json({ data: formatRows(result) }, { status: 200 });
}
export async function actSetCartItem(e: Event) {
  const result = await cartServices.rawSetCartItem(
    actor(e),
    param(e),
    cartItemInput.parse(await body(e)),
  );
  return e.json({ data: formatRows(result) }, { status: 201 });
}
export async function actRemoveCartItem(e: Event) {
  const result = await cartServices.rawRemoveCartItem(
    actor(e),
    param(e),
    param(e, "itemId"),
    cartRemoveInput.parse(await body(e)).version,
  );
  return e.json({ data: formatRows(result) }, { status: 200 });
}
export async function actQuoteCart(e: Event) {
  const result = await cartServices.rawQuoteCart(
    actor(e),
    quoteInput.parse(await body(e)),
  );
  return e.json({ data: formatRows(result) }, { status: 200 });
}
