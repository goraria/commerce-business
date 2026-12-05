import { sql } from "drizzle-orm";
import { database } from "@/database";
import { rawRows } from "@/database"
import { fail } from "@/lib/errors"
import { rawEnsureCustomerByActor } from "@/models/customer"
import * as cart from "@/models/cart";
import * as order from "@/models/order";
import * as customer from "@/models/customer";
import {
  productCard,
  addressCard,
  orderCard,
  majorAmount,
} from "@/utils/storefront";
import {
  storefrontQuery,
  storefrontItem,
  storefrontCheckout,
} from "@/schemas/storefront";
import { quoteInput, checkoutInput, addressInput } from "@/schemas/commerce";
import { optionPrice } from "@/utils/pricing";
import type { Actor } from "@/utils/interface";
import type { BusinessKind } from "@/utils/constant";
export async function rawListCategory(business?: BusinessKind) {
  return rawRows(
    sql`SELECT DISTINCT ON(c.slug) c.slug AS id,NULL AS "parentId",c.slug AS code,c.name,c.slug,NULL AS description,NULL AS "iconMediaId",0 AS level,true AS "isLeaf" FROM commerce.category c JOIN commerce.merchant_profile m ON m.id=c.merchant_id WHERE c.active AND m.status='active' ${business?sql`AND EXISTS(SELECT 1 FROM commerce.store_profile bs WHERE bs.merchant_id=m.id AND bs.active AND bs.business_kind=${business})`:sql``} ORDER BY c.slug,c.merchant_id LIMIT 100`,
  );
}
export async function rawListProduct(raw: unknown) {
  const p = storefrontQuery.parse(raw);
  const where = sql`p.status='active' AND m.status='active' AND v.active AND s.active
    ${p.business?sql`AND s.business_kind=${p.business}`:sql``}
    ${p.ids?(p.ids.length?sql`AND p.id IN(${sql.join(p.ids.map(id=>sql`${id}::uuid`),sql`,`)})`:sql`AND false`):sql``}
    AND p.title ILIKE ${"%" + p.query + "%"}
    ${p.category ? sql`AND EXISTS(SELECT 1 FROM commerce.category c WHERE c.id=p.category_id AND c.active AND (c.id::text=${p.category} OR c.slug=${p.category}))` : sql``}
    ${p.store ? sql`AND (s.id::text=${p.store} OR s.code=${p.store})` : sql``}
    ${p.minPrice !== undefined ? sql`AND v.price_minor>=${p.minPrice}` : sql``}
    ${p.maxPrice !== undefined ? sql`AND v.price_minor<=${p.maxPrice}` : sql``}`;
  const from = sql`FROM commerce.product p JOIN commerce.merchant_profile m ON m.id=p.merchant_id JOIN LATERAL(SELECT v.* FROM commerce.variant v WHERE v.product_id=p.id AND v.active ${p.minPrice !== undefined ? sql`AND v.price_minor>=${p.minPrice}` : sql``} ${p.maxPrice !== undefined ? sql`AND v.price_minor<=${p.maxPrice}` : sql``} ORDER BY v.price_minor,v.id LIMIT 1) v ON true JOIN LATERAL(SELECT s.* FROM commerce.store_profile s WHERE s.merchant_id=m.id AND s.active ${p.business?sql`AND s.business_kind=${p.business}`:sql``} ${p.store ? sql`AND (s.id::text=${p.store} OR s.code=${p.store})` : sql``} ORDER BY s.id LIMIT 1) s ON true`;
  const sorting =
    p.sort === "price_asc"
      ? sql`v.price_minor ASC`
      : p.sort === "price_desc"
        ? sql`v.price_minor DESC`
        : p.sort === "popular"
          ? sql`coalesce((SELECT sum(oi.quantity) FROM commerce.order_item oi JOIN commerce.variant pv ON pv.id=oi.variant_id JOIN commerce."order" o ON o.id=oi.order_id WHERE pv.product_id=p.id AND o.payment_status='paid' AND o.created_at>now()-interval '90 days'),0) DESC`
          : sql`p.created_at DESC`;
  const data = await rawRows(
    sql`SELECT p.*,v.id AS variant_id,v.price_minor,m.currency,s.id AS store_id,s.name AS store_name ${from} WHERE ${where} ORDER BY ${sorting},p.id,v.id,s.id LIMIT ${p.limit} OFFSET ${p.offset}`,
  );
  const [count] = await rawRows(
    sql`SELECT count(*)::int AS total ${from} WHERE ${where}`,
  );
  return {
    data: data.map(productCard),
    pagination: {
      total: count!.total,
      limit: p.limit,
      offset: p.offset,
      returned: data.length,
      hasMore: p.offset + data.length < count!.total,
    },
  };
}
export async function rawGetProduct(id: string, business?: BusinessKind) {
  const [p] = await rawRows(
    sql`SELECT p.* FROM commerce.product p JOIN commerce.merchant_profile m ON m.id=p.merchant_id WHERE (p.id::text=${id} OR p.slug=${id}) AND p.status='active' AND m.status='active' ${business?sql`AND EXISTS(SELECT 1 FROM commerce.store_profile bs WHERE bs.merchant_id=m.id AND bs.active AND bs.business_kind=${business})`:sql``}`,
  );
  if (!p) fail(404, "product_not_found");
  const offers = await rawRows(
    sql`SELECT p.id AS "listingId",v.id AS "listingVariantId",v.id AS "variantId",v.title AS "variantTitle",v.sku AS "sellerSku",v.price_minor::float AS price,NULL AS "compareAtPrice",m.currency,1 AS "minimumQuantity",99 AS "maximumQuantity",s.id AS "storeId",s.name AS "storeName",s.code AS "storeSlug",CASE WHEN NOT v.stock_managed THEN 10000 ELSE coalesce((SELECT sum(b.on_hand-b.reserved)::int FROM commerce.balance b JOIN commerce.warehouse w ON w.id=b.warehouse_id WHERE b.variant_id=v.id AND w.store_id=s.id AND w.active),0) END AS stock FROM commerce.product p JOIN commerce.variant v ON v.product_id=p.id JOIN commerce.merchant_profile m ON m.id=p.merchant_id JOIN commerce.store_profile s ON s.merchant_id=m.id WHERE p.id=${p.id}::uuid AND v.active AND s.active ${business?sql`AND s.business_kind=${business}`:sql``} ORDER BY v.id,s.id`,
  );
  return {
    id: p.id,
    title: p.title,
    description: p.description,
    kind: p.kind,
    slug: p.slug ?? p.id,
    modelNumber: null,
    manufacturer: null,
    requiresShipping: p.kind === "physical",
    brand: null,
    brandSlug: null,
    attributes: [],
    media: p.media_asset_ids.map((mediaId: string, i: number) => ({
      id: mediaId,
      mediaId,
      role: i ? "gallery" : "thumbnail",
      alt: p.title,
      position: i,
    })),
    offers: offers.map((o) => ({
      ...o,
      price: majorAmount(o.price, o.currency),
    })),
  };
}
export async function rawListStore(business?: BusinessKind, ids?:string[]) {
  return rawRows(
    sql`SELECT s.id,s.merchant_id AS "merchantId",s.name,s.code AS slug,NULL AS description,'merchant' AS type,'standard' AS badge,coalesce(s.address->>'country','VN') AS "countryCode",NULL AS "logoMediaId",false AS "isDemo" FROM commerce.store_profile s JOIN commerce.merchant_profile m ON m.id=s.merchant_id WHERE s.active AND m.status='active' ${business?sql`AND s.business_kind=${business}`:sql``} ${ids?(ids.length?sql`AND s.id IN(${sql.join(ids.map(id=>sql`${id}::uuid`),sql`,`)})`:sql`AND false`):sql``} ORDER BY s.name,s.id LIMIT 100`,
  );
}
export async function rawGetStore(id: string, business?: BusinessKind) {
  const matches = await rawRows(sql`SELECT s.id,s.merchant_id AS "merchantId",s.name,s.code AS slug,NULL AS description,'merchant' AS type,'standard' AS badge,coalesce(s.address->>'country','VN') AS "countryCode",NULL AS "logoMediaId",false AS "isDemo" FROM commerce.store_profile s JOIN commerce.merchant_profile m ON m.id=s.merchant_id WHERE (s.id::text=${id} OR s.code=${id}) AND s.active AND m.status='active' ${business?sql`AND s.business_kind=${business}`:sql``} ORDER BY s.id LIMIT 2`);
  if (matches.length > 1) fail(409, "ambiguous_store");
  const store = matches[0];
  if (!store) fail(404, "store_not_found");
  const products = await rawListProduct({ store: store.id,business });
  return {
    ...store,
    bannerMediaId: null,
    createdAt: null,
    productCount: products.pagination.total,
    categories: await rawListCategory(business),
    products: products.data,
  };
}
export async function rawCurrentCart(a: Actor) {
  const carts = await rawRows(
    sql`SELECT c.id FROM commerce.cart c JOIN commerce.customer cu ON cu.id=c.customer_id WHERE cu.user_id=${a.id}::uuid AND c.status='active' ORDER BY c.id LIMIT 2`,
  );
  if (carts.length > 1) fail(409, "multiple_active_carts_use_cart_id");
  return carts[0]?.id as string | undefined;
}
export async function rawGetCart(a: Actor) {
  const id = await rawCurrentCart(a);
  if (!id)
    return {
      id: null,
      version: 0,
      currency: "VND",
      items: [],
      subtotal: 0,
      quantity: 0,
    };
  const c: Record<string, any> = await cart.rawGetCart(a, id);
  const items = await rawRows(
    sql`SELECT ci.id,ci.quantity,v.price_minor::float AS "unitPrice",(v.price_minor*ci.quantity)::float AS "lineTotal",m.currency,v.id AS "listingVariantId",p.id AS "productId",p.id AS "productSlug",p.title AS "productTitle",v.id AS "variantId",v.title AS "variantTitle",v.sku AS "sellerSku",s.id AS "storeId",s.name AS "storeName",s.id AS "storeSlug",p.media_asset_ids->>0 AS "mediaId" FROM commerce.cart_item ci JOIN commerce.variant v ON v.id=ci.variant_id JOIN commerce.product p ON p.id=v.product_id JOIN commerce.merchant_profile m ON m.id=p.merchant_id JOIN commerce.store_profile s ON s.id=${c.store_id}::uuid WHERE ci.cart_id=${id}::uuid ORDER BY ci.id`,
  );
  const choices = await rawRows(
    sql`SELECT ci.id,ci.choices,p.option_groups FROM commerce.cart_item ci JOIN commerce.variant v ON v.id=ci.variant_id JOIN commerce.product p ON p.id=v.product_id WHERE ci.cart_id=${id}::uuid`,
  );
  const priced = items.map((i) => {
    const choice = choices.find((c) => c.id === i.id)!;
    const unit =
      Number(i.unitPrice) + optionPrice(choice.option_groups, choice.choices);
    return {
      ...i,
      quantity: Number(i.quantity),
      unitPrice: majorAmount(unit, i.currency),
      lineTotal: majorAmount(unit * Number(i.quantity), i.currency),
    };
  });
  return {
    id,
    version: c.version,
    currency: items[0]?.currency ?? "VND",
    items: priced,
    subtotal: priced.reduce((s, i) => s + i.lineTotal, 0),
    quantity: priced.reduce((s, i) => s + i.quantity, 0),
  };
}
export async function rawAddItem(a: Actor, raw: unknown) {
  const p = storefrontItem.parse(raw);
  const [v] = await rawRows(
    sql`SELECT v.merchant_id,s.id AS store_id FROM commerce.variant v JOIN commerce.store_profile s ON s.merchant_id=v.merchant_id WHERE v.id=${p.listingVariantId}::uuid AND v.active AND s.active AND s.id=${p.storeId}::uuid`,
  );
  if (!v) fail(404, "variant_not_found");
  // Advisory lock covers selecting/creating the convenience single-store cart.
  await database.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${a.id + ":storefront-cart"},0))`,
    );
    const c = await rawEnsureCustomerByActor(a, tx);
    const [old] = await rawRows(
      sql`SELECT * FROM commerce.cart WHERE customer_id=${c.id}::uuid AND status='active' ORDER BY id LIMIT 1`,
      tx,
    );
    if (
      old &&
      (old.merchant_id !== v.merchant_id || old.store_id !== v.store_id)
    )
      fail(409, "checkout_current_store_first");
    if (!old)
      await tx.execute(
        sql`INSERT INTO commerce.cart(merchant_id,store_id,customer_id) VALUES(${v.merchant_id}::uuid,${v.store_id}::uuid,${c.id}::uuid)`,
      );
  });
  const id = (await rawCurrentCart(a))!;
  const c: Record<string, any> = await cart.rawGetCart(a, id);
  await cart.rawSetCartItem(a, id, {
    version: c.version,
    variantId: p.listingVariantId,
    quantity: p.quantity,
    choices: p.choices,
  });
  return rawGetCart(a);
}
export async function rawMutateItem(a: Actor, id: string, quantity?: number) {
  const cid = await rawCurrentCart(a);
  if (!cid) fail(404, "cart_not_found");
  const c: Record<string, any> = await cart.rawGetCart(a, cid);
  if (quantity === undefined) await cart.rawRemoveCartItem(a, cid, id, c.version);
  else {
    const item = c.items.find((i: Record<string, any>) => i.id === id);
    if (!item) fail(404, "item_not_found");
    await cart.rawUpdateCartItem(a, cid, id, {
      version: c.version,
      variantId: item.variant_id,
      quantity,
      choices: item.choices,
    });
  }
  return rawGetCart(a);
}
export async function rawListAddress(a: Actor) {
  return (await customer.rawListAddress(a)).map(addressCard);
}
export async function rawSaveAddress(
  a: Actor,
  raw: Record<string, any>,
  id?: string,
) {
  const p = addressInput.parse({
    recipient: raw.recipientName,
    phone: raw.phone,
    line1: [raw.line1, raw.line2, raw.ward, raw.district]
      .filter(Boolean)
      .join(", "),
    city: raw.province,
    country: raw.countryCode,
    postalCode: raw.postalCode ?? null,
    isDefault: raw.isDefaultShipping ?? false,
  });
  return addressCard((await customer.rawSaveAddress(a, id ?? null, p))!);
}
export async function rawQuote(a: Actor, addressId: string|null,delivery:"delivery"|"pickup"="delivery") {
  const id = await rawCurrentCart(a);
  if (!id) fail(404, "cart_not_found");
  return cart.rawQuoteCart(
    a,
    quoteInput.parse({ cartId: id, addressId:delivery==="pickup"?null:addressId, delivery }),
  );
}
export async function rawCheckout(a: Actor, raw: unknown) {
  const p = storefrontCheckout.parse(raw),
    cid = await rawCurrentCart(a);
  if (!cid) {
    // Native checkout handles idempotent retries even after the cart converted.
    const [old] = await rawRows(
      sql`SELECT o.* FROM commerce."order" o JOIN commerce.customer c ON c.id=o.customer_id WHERE c.user_id=${a.id}::uuid AND o.idempotency_key=${p.idempotencyKey}`,
    );
    if (old && old.fingerprint)
      return orderCard(
        (await order.rawCheckout(
          a,
          checkoutInput.parse({
            cartId: old.cart_id,
            addressId: p.delivery==="pickup"?null:p.shippingAddressId,
            delivery: p.delivery,
            expectedTotalMinor: p.expectedTotalMinor,
            version: p.version,
            idempotencyKey: p.idempotencyKey,
            note: p.note,
          }),
        ))!,
      );
    fail(404, "cart_not_found");
  }
  const o = await order.rawCheckout(
    a,
    checkoutInput.parse({
      cartId: cid,
      addressId: p.delivery==="pickup"?null:p.shippingAddressId,
      delivery: p.delivery,
      expectedTotalMinor: p.expectedTotalMinor,
      version: p.version,
      idempotencyKey: p.idempotencyKey,
      note: p.note,
    }),
  );
  return orderCard(o!);
}
export async function rawListOrder(
  a: Actor,
  p: { limit: number; offset: number; q: string },
) {
  const data = await order.rawListOrder(a, p);
  return {
    data: data.map(orderCard),
    pagination: {
      total: data[0]?.total ?? 0,
      limit: p.limit,
      offset: p.offset,
    },
  };
}
export async function rawGetOrder(a: Actor, id: string) {
  const o: Record<string, any> = await order.rawGetOrder(a, id);
  return {
    ...orderCard(o),
    note: o.note,
    cancellationReason: o.cancellation_reason,
    addresses: [{ ...addressCard(o.address), kind: "shipping" }],
    stores: [
      {
        id: o.store_id,
        storeName: "Store",
        storeSlug: o.store_id,
        storeOrderNumber: o.id,
        status: o.status,
        grandTotal: majorAmount(Number(o.total_minor), o.currency),
        items: o.items.map((i: Record<string, any>) => ({
          id: i.id,
          productTitle: i.title,
          variantTitle: i.title,
          sellerSku: i.sku,
          quantity: i.quantity,
          unitPrice: majorAmount(Number(i.unit_minor), o.currency),
          lineTotal: majorAmount(Number(i.unit_minor) * i.quantity, o.currency),
        })),
      },
    ],
  };
}
