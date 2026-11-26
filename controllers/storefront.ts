import { z } from "@gorth-com/structure/cores/zod";
import { uuid, pageInput } from "@/schemas/commerce";
import {
  businessKind,
  publicStoreIds,
  storefrontQuote,
} from "@/schemas/storefront";
import type { ApiContext } from "@/types/auth";
import * as services from "@/services/storefront";
import * as customer from "@/models/customer";
import * as order from "@/models/order";
const id = (e: ApiContext) => uuid.parse(e.req.param("id"));
const slug = (e: ApiContext) =>
  z
    .string()
    .regex(/^[a-z0-9-]{1,180}$/)
    .parse(e.req.param("id"));
const getQueryValues = (request: Request) =>
  Object.fromEntries(new URL(request.url).searchParams);
const data = (value: unknown) => Response.json({ data: value });
export async function actCatalog(e: ApiContext) {
  return data({
    categories: await services.rawListCategory(
      businessKind.parse(getQueryValues(e.req.raw).business),
    ),
    featured: (await services.rawListProduct(getQueryValues(e.req.raw))).data,
  });
}
export async function actCategory(e: ApiContext) {
  return data(
    await services.rawListCategory(
      businessKind.parse(getQueryValues(e.req.raw).business),
    ),
  );
}
export async function actCategoryDetail(e: ApiContext) {
  const key = slug(e);
  const business = businessKind.parse(getQueryValues(e.req.raw).business);
  const c = (await services.rawListCategory(business)).find((x) => x.id === key);
  return data(
    c
      ? {
          ...c,
          products: (await services.rawListProduct({ category: key, business }))
            .data,
        }
      : null,
  );
}
export async function actProduct(e: ApiContext) {
  return e.json(await services.rawListProduct(getQueryValues(e.req.raw)));
}
export async function actProductDetail(e: ApiContext) {
  return data(
    await services.rawGetProduct(
      slug(e),
      businessKind.parse(getQueryValues(e.req.raw).business),
    ),
  );
}
export async function actStore(e: ApiContext) {
  return data(
    await services.rawListStore(
      businessKind.parse(getQueryValues(e.req.raw).business),
      publicStoreIds.parse(getQueryValues(e.req.raw).ids),
    ),
  );
}
export async function actStoreDetail(e: ApiContext) {
  return data(
    await services.rawGetStore(
      slug(e),
      businessKind.parse(getQueryValues(e.req.raw).business),
    ),
  );
}
export async function actGetCart(e: ApiContext) {
  return data(await services.rawGetCart(e.get("actor")!));
}
export async function actAddItem(e: ApiContext) {
  return data(await services.rawAddItem(e.get("actor")!, await e.req.json()));
}
export async function actUpdateItem(e: ApiContext) {
  const p = z
    .object({ quantity: z.number().int().min(1).max(99) })
    .strict()
    .parse(await e.req.json());
  return data(await services.rawMutateItem(e.get("actor")!, id(e), p.quantity));
}
export async function actRemoveItem(e: ApiContext) {
  return data(await services.rawMutateItem(e.get("actor")!, id(e)));
}
export async function actListAddress(e: ApiContext) {
  return data(await services.rawListAddress(e.get("actor")!));
}
export async function actSaveAddress(e: ApiContext) {
  return data(
    await services.rawSaveAddress(
      e.get("actor")!,
      await e.req.json(),
      e.req.param("id"),
    ),
  );
}
export async function actDeleteAddress(e: ApiContext) {
  return data(await customer.rawDeleteAddress(e.get("actor")!, id(e)));
}
export async function actQuote(e: ApiContext) {
  const p = storefrontQuote.parse(await e.req.json());
  return data(
    await services.rawQuote(e.get("actor")!, p.shippingAddressId, p.delivery),
  );
}
export async function actCheckout(e: ApiContext) {
  return data(await services.rawCheckout(e.get("actor")!, await e.req.json()));
}
export async function actListOrder(e: ApiContext) {
  return e.json(
    await services.rawListOrder(
      e.get("actor")!,
      pageInput.parse(getQueryValues(e.req.raw)),
    ),
  );
}
export async function actGetOrder(e: ApiContext) {
  return data(await services.rawGetOrder(e.get("actor")!, id(e)));
}
export async function actCancelOrder(e: ApiContext) {
  const p = z
    .object({
      version: z.number().int().positive(),
      reason: z.string().trim().min(3).max(500).optional(),
    })
    .strict()
    .parse(await e.req.json());
  return data(
    await order.rawCancelOrder(e.get("actor")!, id(e), p.version, p.reason),
  );
}
