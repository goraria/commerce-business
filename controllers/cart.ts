import type { ApiContext } from "@/types/auth";
import * as cartServices from "@/models/cart";
import { actor, param, page, body } from "@/utils/controller";
import { formatRows, formatPage } from "@/utils/formatter";
import {
  cartInput,
  cartItemInput,
  cartRemoveInput,
  quoteInput,
} from "@/schemas/commerce";
export async function actUpdateCartItem(e: ApiContext) {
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
export async function actCreateCart(e: ApiContext) {
  const result = await cartServices.rawCreateCart(
    actor(e),
    param(e, "merchantId"),
    cartInput.parse(await body(e)),
  );
  return e.json({ data: formatRows(result) }, { status: 201 });
}
export async function actGetCart(e: ApiContext) {
  const result = await cartServices.rawGetCart(actor(e), param(e));
  return e.json({ data: formatRows(result) }, { status: 200 });
}
export async function actSetCartItem(e: ApiContext) {
  const result = await cartServices.rawSetCartItem(
    actor(e),
    param(e),
    cartItemInput.parse(await body(e)),
  );
  return e.json({ data: formatRows(result) }, { status: 201 });
}
export async function actRemoveCartItem(e: ApiContext) {
  const result = await cartServices.rawRemoveCartItem(
    actor(e),
    param(e),
    param(e, "itemId"),
    cartRemoveInput.parse(await body(e)).version,
  );
  return e.json({ data: formatRows(result) }, { status: 200 });
}
export async function actQuoteCart(e: ApiContext) {
  const result = await cartServices.rawQuoteCart(
    actor(e),
    quoteInput.parse(await body(e)),
  );
  return e.json({ data: formatRows(result) }, { status: 200 });
}
