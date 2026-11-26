import { getRouterParam } from "nitro/h3";
import { z } from "@gorth-com/structure/cores/zod";
import { uuid, pageInput } from "@/schemas/commerce";
import {
  businessKind,
  publicStoreIds,
  storefrontQuote,
} from "@/schemas/storefront";
import type { AppEvent } from "@/types/auth";
import * as services from "@/services/storefront";
import * as customer from "@/services/customer";
import * as order from "@/services/order";
const id = (e: AppEvent) => uuid.parse(getRouterParam(e, "id"));
const slug = (e: AppEvent) =>
  z
    .string()
    .regex(/^[a-z0-9-]{1,180}$/)
    .parse(getRouterParam(e, "id"));
const getQueryValues = (e: AppEvent) =>
  Object.fromEntries(new URL(e.req.url).searchParams);
const data = (value: unknown) => Response.json({ data: value });
export async function catalog(e: AppEvent) {
  return data({
    categories: await services.listCategory(
      businessKind.parse(getQueryValues(e).business),
    ),
    featured: (await services.listProduct(getQueryValues(e))).data,
  });
}
export async function category(e: AppEvent) {
  return data(
    await services.listCategory(businessKind.parse(getQueryValues(e).business)),
  );
}
export async function categoryDetail(e: AppEvent) {
  const key = slug(e);
  const business = businessKind.parse(getQueryValues(e).business);
  const c = (await services.listCategory(business)).find((x) => x.id === key);
  return data(
    c
      ? {
          ...c,
          products: (await services.listProduct({ category: key, business }))
            .data,
        }
      : null,
  );
}
export async function product(e: AppEvent) {
  return Response.json(await services.listProduct(getQueryValues(e)));
}
export async function productDetail(e: AppEvent) {
  return data(
    await services.getProduct(
      slug(e),
      businessKind.parse(getQueryValues(e).business),
    ),
  );
}
export async function store(e: AppEvent) {
  return data(
    await services.listStore(
      businessKind.parse(getQueryValues(e).business),
      publicStoreIds.parse(getQueryValues(e).ids),
    ),
  );
}
export async function storeDetail(e: AppEvent) {
  return data(
    await services.getStore(
      slug(e),
      businessKind.parse(getQueryValues(e).business),
    ),
  );
}
export async function getCart(e: AppEvent) {
  return data(await services.getCart(e.context.actor!));
}
export async function addItem(e: AppEvent) {
  return data(await services.addItem(e.context.actor!, await e.req.json()));
}
export async function updateItem(e: AppEvent) {
  const p = z
    .object({ quantity: z.number().int().min(1).max(99) })
    .strict()
    .parse(await e.req.json());
  return data(await services.mutateItem(e.context.actor!, id(e), p.quantity));
}
export async function removeItem(e: AppEvent) {
  return data(await services.mutateItem(e.context.actor!, id(e)));
}
export async function listAddress(e: AppEvent) {
  return data(await services.listAddress(e.context.actor!));
}
export async function saveAddress(e: AppEvent) {
  return data(
    await services.saveAddress(
      e.context.actor!,
      await e.req.json(),
      getRouterParam(e, "id"),
    ),
  );
}
export async function deleteAddress(e: AppEvent) {
  return data(await customer.deleteAddress(e.context.actor!, id(e)));
}
export async function quote(e: AppEvent) {
  const p = storefrontQuote.parse(await e.req.json());
  return data(
    await services.quote(e.context.actor!, p.shippingAddressId, p.delivery),
  );
}
export async function checkout(e: AppEvent) {
  return data(await services.checkout(e.context.actor!, await e.req.json()));
}
export async function listOrder(e: AppEvent) {
  return Response.json(
    await services.listOrder(
      e.context.actor!,
      pageInput.parse(getQueryValues(e)),
    ),
  );
}
export async function getOrder(e: AppEvent) {
  return data(await services.getOrder(e.context.actor!, id(e)));
}
export async function cancelOrder(e: AppEvent) {
  const p = z
    .object({
      version: z.number().int().positive(),
      reason: z.string().trim().min(3).max(500).optional(),
    })
    .strict()
    .parse(await e.req.json());
  return data(
    await order.cancelOrder(e.context.actor!, id(e), p.version, p.reason),
  );
}
