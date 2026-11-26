import type { AppEvent } from "@/types/auth";
import * as cartServices from "@/services/cart";
import { actor, param, page, body } from "@/utils/controller";
import { formatRows, formatPage } from "@/utils/formatter";
import {
  cartInput,
  cartItemInput,
  cartRemoveInput,
  quoteInput,
} from "@/schemas/commerce";
export async function updateCartItem(e: AppEvent) {
  return Response.json(
    {
      data: formatRows(
        await cartServices.updateCartItem(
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
export async function createCart(e: AppEvent) {
  const result = await cartServices.createCart(
    actor(e),
    param(e, "merchantId"),
    cartInput.parse(await body(e)),
  );
  return Response.json({ data: formatRows(result) }, { status: 201 });
}
export async function getCart(e: AppEvent) {
  const result = await cartServices.getCart(actor(e), param(e));
  return Response.json({ data: formatRows(result) }, { status: 200 });
}
export async function setCartItem(e: AppEvent) {
  const result = await cartServices.setCartItem(
    actor(e),
    param(e),
    cartItemInput.parse(await body(e)),
  );
  return Response.json({ data: formatRows(result) }, { status: 201 });
}
export async function removeCartItem(e: AppEvent) {
  const result = await cartServices.removeCartItem(
    actor(e),
    param(e),
    param(e, "itemId"),
    cartRemoveInput.parse(await body(e)).version,
  );
  return Response.json({ data: formatRows(result) }, { status: 200 });
}
export async function quoteCart(e: AppEvent) {
  const result = await cartServices.quoteCart(
    actor(e),
    quoteInput.parse(await body(e)),
  );
  return Response.json({ data: formatRows(result) }, { status: 200 });
}
