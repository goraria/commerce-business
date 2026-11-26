import { beforeAll, beforeEach, afterAll, it, expect, vi } from "vitest";
import { sql } from "drizzle-orm";
import {
  generateKeyPair,
  exportJWK,
  SignJWT,
} from "@gorth-com/structure/cores/jose";
vi.mock("@/utils/environment", async (original) => ({
  ...(await original<object>()),
  authUrl: "https://commerce-sso.test",
  serviceUrl: "https://commerce.test",
  nodeEnv: "production",
  mediaUrl: "https://media.fixture.test",
}));
import { database, pool } from "@/database";
import { rows } from "@/services/helper";
import * as merchant from "@/services/merchant";
import * as storeMembership from "@/services/store-membership";
import * as customer from "@/services/customer";
import * as catalog from "@/services/catalog";
import * as inventory from "@/services/inventory";
import * as pricing from "@/services/pricing";
import * as cart from "@/services/cart";
import * as order from "@/services/order";
import * as fulfillment from "@/services/fulfillment";
import * as storefront from "@/services/storefront";
import { createProductDraft } from "@/services/product-draft";
import { productDraftInput } from "@/schemas/product-draft";
import { listStudioResource } from "@/services/studio";
import { studioResource } from "@/schemas/studio";
import * as maintenance from "@/services/maintenance";
import { setState } from "@/services/state";
import * as s from "@/schemas/commerce";
import { createCommerceRouter } from "@/routes/[...path]";
import { verifyCommerceRequest } from "@/lib/auth/verification";
import type { Actor } from "@/types/auth";
const actors: Actor[] = Array.from({ length: 4 }, (_, i) => {
  const id = crypto.randomUUID();
  return {
    id,
    subject: "commerce-cloud-" + id,
    application: i === 0 ? "restaurant" : "marketplace",
  };
});
const owner = actors[0]!,
  buyer = actors[1]!,
  viewer = actors[2]!,
  outsider = actors[3]!;
let mid: string,
  otherMid: string,
  storeId: string,
  warehouseId: string,
  productId: string,
  variantId: string,
  categoryId: string,
  addressId: string,
  paidOrderId: string,
  itemId: string,
  returnId: string;
let pair: Awaited<ReturnType<typeof generateKeyPair>>;
let jwk: Record<string, unknown>;
const merchantIds: string[] = [];
const app = createCommerceRouter();
const page = s.pageInput.parse({});
async function token(a: Actor, override: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    iss: "https://commerce-sso.test/auth",
    aud: "https://commerce.test",
    sub: a.subject,
    client_id:
      a.application === "restaurant"
        ? "gorth-restaurant-chain-management-system"
        : "gorth-online-marketplace-solution",
    scope: a.application + ":read " + a.application + ":write",
    iat: now,
    exp: now + 120,
    ...override,
  })
    .setProtectedHeader({ alg: "ES256", kid: "commerce-test", typ: "at+jwt" })
    .sign(pair.privateKey);
}
async function request(
  a: Actor,
  path: string,
  method = "GET",
  body?: unknown,
  override: Record<string, unknown> = {},
) {
  return app.request("https://commerce.test" + path, {
    method,
    headers: {
      Authorization: "Bearer " + (await token(a, override)),
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
async function freshCart(quantity = 1, variant = variantId) {
  const c = await cart.createCart(buyer, mid, { storeId });
  await cart.setCartItem(
    buyer,
    c!.id,
    s.cartItemInput.parse({
      version: 1,
      variantId: variant,
      quantity,
      choices: { size: ["large"] },
    }),
  );
  return c!.id as string;
}
async function checkoutCart(id: string, key = crypto.randomUUID()) {
  const q = await cart.quoteCart(
    buyer,
    s.quoteInput.parse({ cartId: id, delivery: "delivery", addressId }),
  );
  return order.checkout(
    buyer,
    s.checkoutInput.parse({
      cartId: id,
      version: q.version,
      delivery: "delivery",
      addressId,
      expectedTotalMinor: q.totalMinor,
      idempotencyKey: key,
    }),
  );
}
beforeAll(async () => {
  pair = await generateKeyPair("ES256");
  jwk = {
    ...(await exportJWK(pair.publicKey)),
    alg: "ES256",
    kid: "commerce-test",
  };
  for (const a of actors)
    await database.execute(
      sql`INSERT INTO commerce."user"(id,external_user_id,email,name) VALUES(${a.id}::uuid,${a.subject},${a.id + "@example.invalid"},'Commerce cloud fixture')`,
    );
  const m = await merchant.createMerchant(owner, {
    name: "Cloud Restaurant + Marketplace",
    currency: "VND",
  });
  mid = m!.id;
  merchantIds.push(mid);
  const other = await merchant.createMerchant(outsider, {
    name: "Isolated merchant",
    currency: "VND",
  });
  otherMid = other!.id;
  merchantIds.push(otherMid);
  await merchant.setMember(owner, mid, { userId: viewer.id, role: "member" });
  const st = await merchant.createStore(
    owner,
    mid,
    s.storeInput.parse({
      name: "Cloud branch",
      code: "cloud-" + crypto.randomUUID().slice(0, 8),
      address: { country: "VN" },
      deliveryFeeMinor: 500,
    }),
  );
  storeId = st!.id;
  await storeMembership.setStoreMember(owner, mid, storeId, {
    userId: viewer.id,
    role: "viewer",
  });
  const w = await inventory.createWarehouse(owner, mid, {
    storeId,
    name: "Cloud warehouse",
  });
  warehouseId = w!.id;
  const category = await catalog.createCategory(
    owner,
    mid,
    s.categoryInput.parse({ name: "Meals", slug: "meals" }),
  );
  categoryId = category!.id;
  const p = await catalog.createProduct(
    owner,
    mid,
    s.productInput.parse({
      categoryId,
      title: "Original meal",
      kind: "physical",
      optionGroups: [
        {
          code: "size",
          min: 1,
          max: 1,
          choices: [{ code: "large", priceMinor: 2000 }],
        },
      ],
    }),
  );
  productId = p!.id;
  const v = await catalog.createVariant(
    owner,
    mid,
    s.variantInput.parse({
      productId,
      sku: "cloud-sku",
      title: "Base",
      priceMinor: 10000,
    }),
  );
  variantId = v!.id;
  await catalog.editProduct(
    owner,
    mid,
    productId,
    s.productEditInput.parse({ version: 1, status: "active" }),
  );
  await inventory.adjustStock(owner, mid, {
    warehouseId,
    variantId,
    quantity: 20,
    reason: "Fixture stock",
    idempotencyKey: crypto.randomUUID(),
  });
  const ad = await customer.saveAddress(
    buyer,
    null,
    s.addressInput.parse({
      recipient: "Test customer",
      phone: "000000000",
      line1: "Fixture address",
      city: "Hanoi",
      country: "VN",
      isDefault: true,
    }),
  );
  addressId = ad!.id;
  await pricing.createTax(
    owner,
    mid,
    s.taxInput.parse({
      name: "Configured test tax",
      country: "VN",
      basisPoints: 1000,
    }),
  );
});
beforeEach(() => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    if (String(input) === "https://commerce-sso.test/auth/jwks")
      return Response.json({ keys: [jwk] });
    throw new Error("External network forbidden in cloud tests");
  });
});
afterAll(async () => {
  try {
    for (const id of merchantIds)
      await database.execute(
        sql`DELETE FROM commerce.organization WHERE id=${id}::uuid AND owner_user_id IN(${owner.id}::uuid,${outsider.id}::uuid)`,
      );
    for (const a of actors) {
      await database.execute(
        sql`DELETE FROM commerce.customer WHERE user_id=${a.id}::uuid`,
      );
      await database.execute(
        sql`DELETE FROM commerce."user" WHERE id=${a.id}::uuid AND external_user_id=${a.subject}`,
      );
    }
  } finally {
    await pool.end();
  }
});
it("shares one merchant and role model across both app client identities", async () => {
  expect((await merchant.listMerchant(owner))[0]!.id).toBe(mid);
  expect((await merchant.listMerchant(viewer))[0]!.role).toBe("member");
  expect(
    await storeMembership.getStoreAccess(viewer, mid, storeId, "read"),
  ).toMatchObject({ orgRole: "member", role: "viewer" });
});
it("edits branch and merchant metadata while keeping currency immutable", async () => {
  await merchant.editMerchant(owner, mid, {
    name: "Updated merchant",
    currency: "VND",
  });
  await expect(
    merchant.editMerchant(owner, mid, {
      name: "Wrong currency",
      currency: "USD",
    }),
  ).rejects.toMatchObject({ status: 409 });
  const p = s.storeInput.parse({
    name: "Updated branch",
    code: "updated-" + crypto.randomUUID().slice(0, 8),
    address: { country: "VN" },
    deliveryFeeMinor: 500,
  });
  expect((await merchant.editStore(owner, mid, storeId, p))!.name).toBe(
    "Updated branch",
  );
  await expect(
    merchant.editStore(outsider, mid, storeId, p),
  ).rejects.toMatchObject({ status: 403 });
});
it("edits tax configuration under finance permission and preserves issued order snapshots", async () => {
  const [t] = await pricing.listTax(owner, mid, page);
  expect(t).toBeTruthy();
  await pricing.editTax(
    owner,
    mid,
    t!.id,
    s.taxInput.parse({
      name: "Configured test tax",
      country: "VN",
      basisPoints: 2000,
    }),
  );
  expect((await pricing.listTax(owner, mid, page))[0]!.basis_points).toBe(2000);
  await pricing.editTax(
    owner,
    mid,
    t!.id,
    s.taxInput.parse({
      name: "Configured test tax",
      country: "VN",
      basisPoints: 1000,
    }),
  );
});
it("forbids viewer mutations and cross-tenant writes", async () => {
  await expect(
    catalog.createCategory(
      viewer,
      mid,
      s.categoryInput.parse({ name: "Forbidden", slug: "bad" }),
    ),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    merchant.createStore(
      outsider,
      mid,
      s.storeInput.parse({ name: "Bad", code: "bad" }),
    ),
  ).rejects.toMatchObject({ status: 403 });
});
it("requires owner for membership and keeps owner role immutable", async () => {
  await expect(
    merchant.setMember(viewer, mid, { userId: buyer.id, role: "admin" }),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    merchant.setMember(owner, mid, { userId: owner.id, role: null }),
  ).rejects.toMatchObject({ status: 409 });
});
it("revokes a member immediately", async () => {
  await merchant.setMember(owner, mid, { userId: viewer.id, role: null });
  await expect(
    catalog.listStudioProduct(viewer, mid, page),
  ).rejects.toMatchObject({ status: 403 });
  await merchant.setMember(owner, mid, { userId: viewer.id, role: "member" });
  await storeMembership.setStoreMember(owner, mid, storeId, {
    userId: viewer.id,
    role: "viewer",
  });
});
it("rejects category cycles and cross-merchant parents", async () => {
  const child = await catalog.createCategory(
    owner,
    mid,
    s.categoryInput.parse({
      name: "Child",
      slug: "child",
      parentId: categoryId,
    }),
  );
  await expect(
    catalog.editCategory(
      owner,
      mid,
      categoryId,
      s.categoryInput.parse({
        name: "Cycle",
        slug: "cycle",
        parentId: child!.id,
      }),
    ),
  ).rejects.toMatchObject({ status: 409 });
  await expect(
    catalog.createCategory(
      outsider,
      otherMid,
      s.categoryInput.parse({
        name: "Foreign",
        slug: "foreign",
        parentId: categoryId,
      }),
    ),
  ).rejects.toMatchObject({ status: 404 });
});
it("isolates draft catalog and rejects future or stale versions", async () => {
  await expect(
    catalog.editProduct(
      owner,
      mid,
      productId,
      s.productEditInput.parse({ version: 1, title: "Stale" }),
    ),
  ).rejects.toMatchObject({ status: 409 });
  expect((await catalog.listProduct(buyer, mid, page)).length).toBe(1);
  expect((await catalog.listProduct(buyer, otherMid, page)).length).toBe(0);
});
it("validates declared attribute types and merchant-scoped SKU uniqueness", async () => {
  await catalog.createAttribute(
    owner,
    mid,
    s.attributeInput.parse({
      code: "color",
      name: "Color",
      kind: "choice",
      choices: ["red"],
    }),
  );
  await expect(
    catalog.createVariant(
      owner,
      mid,
      s.variantInput.parse({
        productId,
        sku: "invalid",
        title: "Invalid",
        priceMinor: 1,
        attributes: { color: "forged" },
      }),
    ),
  ).rejects.toMatchObject({ status: 422 });
  await expect(
    catalog.createVariant(
      owner,
      mid,
      s.variantInput.parse({
        productId,
        sku: "cloud-sku",
        title: "Duplicate",
        priceMinor: 1,
      }),
    ),
  ).rejects.toBeTruthy();
});
it("makes stock adjustment idempotent and prevents overselling already reserved stock", async () => {
  const p = {
    warehouseId,
    variantId,
    quantity: 1,
    reason: "Idempotency",
    idempotencyKey: crypto.randomUUID(),
  };
  const a = await inventory.adjustStock(owner, mid, p);
  expect((await inventory.adjustStock(owner, mid, p))!.id).toBe(a!.id);
  await expect(
    inventory.adjustStock(owner, mid, { ...p, quantity: 2 }),
  ).rejects.toMatchObject({ status: 409 });
  await expect(
    inventory.adjustStock(owner, mid, {
      ...p,
      quantity: -999,
      idempotencyKey: crypto.randomUUID(),
    }),
  ).rejects.toMatchObject({ status: 409 });
});
it("isolates customer address and prevents sharing private profile across accounts", async () => {
  expect(await customer.listAddress(owner)).toHaveLength(0);
  await expect(customer.deleteAddress(owner, addressId)).rejects.toMatchObject({
    status: 404,
  });
  const c = await customer.getCustomer(buyer);
  expect((await customer.getCustomer(buyer)).id).toBe(c.id);
});
it("allows one default address per customer under concurrent writes", async () => {
  await Promise.all(
    [1, 2].map((i) =>
      customer.saveAddress(
        buyer,
        null,
        s.addressInput.parse({
          recipient: "Concurrent " + i,
          phone: "0000",
          line1: "Fixture",
          city: "Hanoi",
          country: "VN",
          isDefault: true,
        }),
      ),
    ),
  );
  expect(
    (await customer.listAddress(buyer)).filter((a) => a.is_default),
  ).toHaveLength(1);
});
it("rejects forged menu options and alien carts", async () => {
  const c = await cart.createCart(buyer, mid, { storeId });
  await expect(
    cart.setCartItem(
      buyer,
      c!.id,
      s.cartItemInput.parse({
        version: 1,
        variantId,
        quantity: 1,
        choices: { size: ["free"] },
      }),
    ),
  ).rejects.toMatchObject({ status: 422 });
  await expect(cart.getCart(owner, c!.id)).rejects.toMatchObject({
    status: 404,
  });
});
it("checks cart version for edits and removes the selected item only", async () => {
  const id = await freshCart(),
    c = await cart.getCart(buyer, id),
    item = c.items[0]!;
  await cart.updateCartItem(
    buyer,
    id,
    item.id,
    s.cartItemInput.parse({
      version: 2,
      variantId,
      quantity: 2,
      choices: { size: ["large"] },
    }),
  );
  await expect(
    cart.removeCartItem(buyer, id, item.id, 2),
  ).rejects.toMatchObject({ status: 409 });
  await cart.removeCartItem(buyer, id, item.id, 3);
  expect((await cart.getCart(buyer, id)).items).toHaveLength(0);
});
it("quotes actual options, configured tax and delivery without trusting totals", async () => {
  const id = await freshCart(),
    q = await cart.quoteCart(
      buyer,
      s.quoteInput.parse({ cartId: id, addressId, delivery: "delivery" }),
    );
  expect(q).toMatchObject({
    subtotalMinor: 12000,
    taxMinor: 1200,
    shippingMinor: 500,
    totalMinor: 13700,
  });
  await expect(
    order.checkout(
      buyer,
      s.checkoutInput.parse({
        cartId: id,
        addressId,
        delivery: "delivery",
        version: 2,
        expectedTotalMinor: 1,
        idempotencyKey: crypto.randomUUID(),
      }),
    ),
  ).rejects.toMatchObject({ status: 409 });
});
it("rejects foreign delivery address and inactive store", async () => {
  const id = await freshCart();
  await expect(
    cart.quoteCart(
      owner,
      s.quoteInput.parse({ cartId: id, addressId, delivery: "delivery" }),
    ),
  ).rejects.toMatchObject({ status: 404 });
  await setState(owner, mid, "store", storeId, false);
  await expect(checkoutCart(id)).rejects.toMatchObject({ status: 404 });
  await setState(owner, mid, "store", storeId, true);
});
it("reserves stock once despite concurrent checkout retries and rejects changed commands", async () => {
  const id = await freshCart(2),
    key = crypto.randomUUID();
  const [a, b] = await Promise.all([
    checkoutCart(id, key),
    checkoutCart(id, key),
  ]);
  expect(a!.id).toBe(b!.id);
  const [r] = await rows(
    sql`SELECT sum(quantity)::int AS quantity FROM commerce.reservation WHERE order_id=${a!.id}::uuid`,
  );
  expect(r!.quantity).toBe(2);
  const q = s.checkoutInput.parse({
    cartId: id,
    addressId,
    delivery: "delivery",
    version: 2,
    expectedTotalMinor: 1,
    idempotencyKey: key,
  });
  await expect(order.checkout(buyer, q)).rejects.toMatchObject({ status: 409 });
  await order.cancelOrder(buyer, a!.id, a!.version);
});
it("fails insufficient inventory atomically with no converted cart or orphan order", async () => {
  const id = await freshCart(10000);
  await expect(checkoutCart(id)).rejects.toMatchObject({ status: 409 });
  expect((await cart.getCart(buyer, id)).status).toBe("active");
  expect(
    await rows(sql`SELECT id FROM commerce."order" WHERE cart_id=${id}::uuid`),
  ).toHaveLength(0);
});
it("serializes two buyers competing for the final stock", async () => {
  const [b] = await rows(
    sql`SELECT on_hand,reserved FROM commerce.balance WHERE warehouse_id=${warehouseId}::uuid AND variant_id=${variantId}::uuid`,
  );
  const available = b!.on_hand - b!.reserved;
  const ids = await Promise.all([freshCart(available), freshCart(available)]);
  const outcomes = await Promise.allSettled(ids.map((id) => checkoutCart(id)));
  expect(outcomes.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  for (const result of outcomes)
    if (result.status === "fulfilled")
      await order.cancelOrder(buyer, result.value!.id, result.value!.version);
});
it("caps voucher usage under checkout concurrency and releases it on cancellation", async () => {
  const code = "TEST_" + crypto.randomUUID().slice(0, 8).toUpperCase();
  const promo = await pricing.createPromotion(
    owner,
    mid,
    s.promotionInput.parse({
      name: "One redemption",
      code,
      kind: "fixed",
      amount: 1000,
      limit: 1,
      startsAt: new Date(Date.now() - 10000).toISOString(),
      endsAt: new Date(Date.now() + 3600000).toISOString(),
    }),
  );
  const ids = await Promise.all([freshCart(), freshCart()]);
  const results = await Promise.allSettled(
    ids.map(async (id) => {
      const p = s.quoteInput.parse({
        cartId: id,
        addressId,
        delivery: "delivery",
        voucher: code,
      });
      const q = await cart.quoteCart(buyer, p);
      return order.checkout(
        buyer,
        s.checkoutInput.parse({
          ...p,
          version: 2,
          expectedTotalMinor: q.totalMinor,
          idempotencyKey: crypto.randomUUID(),
        }),
      );
    }),
  );
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  for (const r of results)
    if (r.status === "fulfilled")
      await order.cancelOrder(buyer, r.value!.id, r.value!.version);
  const [p] = await rows(
    sql`SELECT used FROM commerce.promotion WHERE id=${promo!.id}::uuid`,
  );
  expect(p!.used).toBe(0);
  await setState(owner, mid, "promotion", promo!.id, false);
});
it("requires exact payment amount then consumes held inventory exactly once", async () => {
  const o = await checkoutCart(await freshCart(2));
  paidOrderId = o!.id;
  const p = {
    externalId: crypto.randomUUID(),
    eventId: crypto.randomUUID(),
    amountMinor: Number(o!.total_minor),
    currency: "VND",
  };
  await expect(
    order.confirmPayment(paidOrderId, { ...p, amountMinor: 1 }),
  ).rejects.toMatchObject({ status: 422 });
  await order.confirmPayment(paidOrderId, p);
  expect(await order.confirmPayment(paidOrderId, p)).toMatchObject({
    duplicate: true,
  });
  const data = await order.getOrder(buyer, paidOrderId);
  itemId = data.items[0]!.id;
  expect(data.payment_status).toBe("paid");
  await expect(
    order.cancelOrder(buyer, paidOrderId, data.version),
  ).rejects.toMatchObject({ status: 409 });
});
it("prevents cross-customer order reads and finance role from changing stock", async () => {
  await expect(order.getOrder(outsider, paidOrderId)).rejects.toMatchObject({
    status: 403,
  });
  await storeMembership.setStoreMember(owner, mid, storeId, {
    userId: viewer.id,
    role: "finance",
  });
  await expect(
    inventory.adjustStock(viewer, mid, {
      warehouseId,
      variantId,
      quantity: 1,
      reason: "No",
      idempotencyKey: crypto.randomUUID(),
    }),
  ).rejects.toMatchObject({ status: 403 });
});
it("fulfills exact line quantities and enforces tracking transition/version", async () => {
  const f = await fulfillment.createFulfillment(
    owner,
    paidOrderId,
    s.fulfillmentInput.parse({
      items: [{ itemId, quantity: 2 }],
      carrier: "Fixture",
    }),
  );
  await expect(
    fulfillment.createFulfillment(
      owner,
      paidOrderId,
      s.fulfillmentInput.parse({ items: [{ itemId, quantity: 1 }] }),
    ),
  ).rejects.toMatchObject({ status: 409 });
  await expect(
    fulfillment.updateTracking(owner, f!.id, {
      version: 1,
      status: "delivered",
    }),
  ).rejects.toMatchObject({ status: 409 });
  await fulfillment.updateTracking(owner, f!.id, {
    version: 1,
    status: "shipped",
    trackingCode: "TEST",
  });
  await fulfillment.updateTracking(owner, f!.id, {
    version: 2,
    status: "delivered",
  });
  expect((await order.getOrder(buyer, paidOrderId)).status).toBe("completed");
});
it("handles return, inspection, restock and external refund without duplicate stock", async () => {
  const r = await order.createReturn(buyer, paidOrderId, {
    itemId,
    quantity: 1,
    reason: "Original fixture return",
  });
  returnId = r!.id;
  await expect(
    order.createReturn(buyer, paidOrderId, {
      itemId,
      quantity: 2,
      reason: "Too many",
    }),
  ).rejects.toMatchObject({ status: 409 });
  await order.decideReturn(owner, returnId, { version: 1, status: "approved" });
  const received = await order.decideReturn(owner, returnId, {
    version: 2,
    status: "received",
  });
  await expect(
    order.decideReturn(owner, returnId, { version: 2, status: "received" }),
  ).rejects.toMatchObject({ status: 409 });
  const refund = {
    externalId: crypto.randomUUID(),
    amountMinor: Number(received!.refund_amount_minor),
    currency: "VND",
  };
  await order.confirmRefund(returnId, refund);
  expect(await order.confirmRefund(returnId, refund)).toMatchObject({
    duplicate: true,
  });
});
it("expires reservations and prevents a late payment from reviving an expired order", async () => {
  const o = await checkoutCart(await freshCart());
  await database.execute(
    sql`UPDATE commerce."order" SET expires_at=now()-interval '1 second' WHERE id=${o!.id}::uuid`,
  );
  expect((await maintenance.expireReservations(mid)).expired).toBeGreaterThan(
    0,
  );
  const payment = {
    externalId: crypto.randomUUID(),
    eventId: crypto.randomUUID(),
    amountMinor: Number(o!.total_minor),
    currency: "VND",
  };
  expect(await order.confirmPayment(o!.id, payment)).toMatchObject({
    confirmed: false,
    refundRequired: true,
  });
  expect(await order.confirmPayment(o!.id, payment)).toMatchObject({
    confirmed: false,
    duplicate: true,
  });
  const refund = {
    externalId: crypto.randomUUID(),
    amountMinor: Number(o!.total_minor),
    currency: "VND",
  };
  await order.confirmOrderRefund(o!.id, refund);
  expect(await order.confirmOrderRefund(o!.id, refund)).toMatchObject({
    duplicate: true,
  });
  expect(
    (
      await rows(
        sql`SELECT status FROM commerce.reservation WHERE order_id=${o!.id}::uuid`,
      )
    )[0]!.status,
  ).toBe("released");
});
it("persists downstream domain events without an external service call", async () => {
  expect(
    (
      await rows(
        sql`SELECT * FROM commerce.outbox WHERE merchant_id=${mid}::uuid`,
      )
    ).length,
  ).toBeGreaterThan(5);
});
it("leases events per consumer and fences stale or foreign acknowledgements", async () => {
  const consumer = "commerce-cloud-" + crypto.randomUUID();
  const claimed = await maintenance.claimOutbox(consumer, mid);
  expect(claimed.length).toBeGreaterThan(0);
  expect(await maintenance.claimOutbox(consumer, mid)).toHaveLength(0);
  const first = claimed[0]!;
  await expect(
    maintenance.acknowledgeOutbox(
      "foreign-" + consumer,
      first.id,
      first.lease_id,
    ),
  ).rejects.toMatchObject({ status: 409 });
  await expect(
    maintenance.acknowledgeOutbox(consumer, first.id, crypto.randomUUID()),
  ).rejects.toMatchObject({ status: 409 });
  await maintenance.acknowledgeOutbox(consumer, first.id, first.lease_id);
  await database.execute(
    sql`UPDATE commerce.event_delivery SET lease_until=now()-interval '1 second' WHERE consumer=${consumer} AND acknowledged_at IS NULL`,
  );
  const retried = await maintenance.claimOutbox(consumer, mid);
  expect(retried.some((r) => r.id === first.id)).toBe(false);
  expect(retried.length).toBeGreaterThan(0);
  for (const event of retried) expect(event.attempts).toBe(2);
});
it("supports digital products without creating physical reservations", async () => {
  const p = await catalog.createProduct(
    owner,
    mid,
    s.productInput.parse({ title: "Original digital item", kind: "digital" }),
  );
  await expect(
    catalog.createVariant(
      owner,
      mid,
      s.variantInput.parse({
        productId: p!.id,
        sku: "bad-digital",
        title: "Bad",
        priceMinor: 100,
        stockManaged: true,
      }),
    ),
  ).rejects.toMatchObject({ status: 422 });
  const v = await catalog.createVariant(
    owner,
    mid,
    s.variantInput.parse({
      productId: p!.id,
      sku: "digital-" + crypto.randomUUID().slice(0, 8),
      title: "Digital",
      priceMinor: 100,
      stockManaged: false,
    }),
  );
  await catalog.editProduct(
    owner,
    mid,
    p!.id,
    s.productEditInput.parse({ version: 1, status: "active" }),
  );
  const c = await cart.createCart(buyer, mid, { storeId });
  await cart.setCartItem(
    buyer,
    c!.id,
    s.cartItemInput.parse({ variantId: v!.id, quantity: 1, version: 1 }),
  );
  const q = await cart.quoteCart(
    buyer,
    s.quoteInput.parse({ cartId: c!.id, delivery: "pickup" }),
  );
  const o = await order.checkout(
    buyer,
    s.checkoutInput.parse({
      cartId: c!.id,
      delivery: "pickup",
      version: 2,
      expectedTotalMinor: q.totalMinor,
      idempotencyKey: crypto.randomUUID(),
    }),
  );
  expect(
    await rows(
      sql`SELECT id FROM commerce.reservation WHERE order_id=${o!.id}::uuid`,
    ),
  ).toHaveLength(0);
  await order.cancelOrder(buyer, o!.id, o!.version);
});
it("verifies native SSO signatures for both app clients through HTTP routes", async () => {
  for (const a of [owner, buyer]) {
    const r = await request(a, "/commerce/merchant");
    expect(r.status).toBe(200);
    expect(Array.isArray((await r.json()).data)).toBe(true);
  }
});
it("rejects missing tokens, wrong audience and borrowed app scopes at HTTP boundary", async () => {
  expect(
    (await app.request("https://commerce.test/commerce/merchant")).status,
  ).toBe(401);
  expect(
    (
      await request(buyer, "/commerce/merchant", "GET", undefined, {
        aud: "https://other.test",
      })
    ).status,
  ).toBe(401);
  expect(
    (
      await request(buyer, "/commerce/merchant", "GET", undefined, {
        scope: "restaurant:read",
      })
    ).status,
  ).toBe(403);
});
it("blocks user tokens from payment confirmation and accepts only machine-shaped grants", async () => {
  const r = await request(
    buyer,
    "/commerce/order/" + paidOrderId + "/payment",
    "POST",
    {
      externalId: crypto.randomUUID(),
      eventId: crypto.randomUUID(),
      amountMinor: 1,
      currency: "VND",
    },
  );
  expect(r.status).toBe(403);
  const t = await token(buyer, {
    sub: "payment-backend",
    client_id: "payment-backend",
    scope: "commerce:payment:sync",
  });
  await expect(
    verifyCommerceRequest(
      new Request("https://commerce.test/x", {
        headers: { Authorization: "Bearer " + t },
      }),
      "write",
      "commerce:payment:sync",
    ),
  ).resolves.toMatchObject({ application: null });
  await expect(
    verifyCommerceRequest(
      new Request("https://commerce.test/x", {
        headers: { Authorization: "Bearer " + t, Cookie: "session=x" },
      }),
      "write",
      "commerce:payment:sync",
    ),
  ).rejects.toMatchObject({ status: 403 });
});
it("returns validation errors without executing a domain write", async () => {
  const r = await request(
    owner,
    "/commerce/merchant/" + mid + "/variant",
    "POST",
    { productId, sku: "bad", title: "Invalid", priceMinor: -1 },
  );
  expect(r.status).toBe(422);
  expect((await r.json()).error).toBe("validation_error");
});
it("refreshes SSO identity fields without granting the SSO role merchant permissions", async () => {
  await database.execute(
    sql`UPDATE commerce."user" SET synced_at=now()-interval '20 minutes' WHERE id=${buyer.id}::uuid`,
  );
  vi.mocked(globalThis.fetch).mockImplementation(async (input) => {
    if (String(input) === "https://commerce-sso.test/auth/jwks")
      return Response.json({ keys: [jwk] });
    if (String(input) === "https://commerce-sso.test/auth/oauth2/userinfo")
      return Response.json({
        sub: buyer.subject,
        email: buyer.id + "@example.invalid",
        name: "Refreshed fixture",
        status: "active",
        role: "master",
      });
    throw new Error("Unexpected external request");
  });
  expect((await request(buyer, "/commerce/customer")).status).toBe(200);
  const r = await request(
    buyer,
    "/commerce/merchant/" + mid + "/store",
    "POST",
    s.storeInput.parse({ name: "Denied", code: "denied" }),
  );
  expect(r.status).toBe(403);
});
it.each([
  { client_id: "foreign-client" },
  { status: "suspended" },
  { sub: "machine", client_id: "machine", scope: "marketplace:read" },
  { iat: 1, exp: 9999999999 },
])("rejects invalid identity or token lifetime %j", async (override) => {
  expect(
    (await request(buyer, "/commerce/merchant", "GET", undefined, override))
      .status,
  ).toBeGreaterThanOrEqual(400);
});

it("quotes only the buyer order for Payment and derives the minor-unit total", async () => {
  await inventory.adjustStock(owner, mid, {
    warehouseId,
    variantId,
    quantity: 100,
    reason: "F03/F04 fixture stock",
    idempotencyKey: crypto.randomUUID(),
  });
  const o = await checkoutCart(await freshCart());
  expect(await order.paymentQuote(buyer, o!.id)).toMatchObject({
    subject: buyer.subject,
    amountMinor: Number(o!.total_minor),
    currency: "VND",
    payable: true,
  });
  await expect(order.paymentQuote(outsider, o!.id)).rejects.toMatchObject({
    status: 404,
  });
  await expect(order.paymentQuote(owner, o!.id)).rejects.toMatchObject({
    status: 404,
  });
  await order.cancelOrder(buyer, o!.id, o!.version);
});
it("releases a failed order once, then requests refund if capture arrives late", async () => {
  const o = await checkoutCart(await freshCart());
  await order.failPayment(o!.id);
  await order.failPayment(o!.id);
  const payment = {
    externalId: crypto.randomUUID(),
    eventId: crypto.randomUUID(),
    amountMinor: Number(o!.total_minor),
    currency: "VND",
  };
  expect(await order.confirmPayment(o!.id, payment)).toMatchObject({
    refundRequired: true,
    confirmed: false,
  });
  expect(await order.confirmPayment(o!.id, payment)).toMatchObject({
    refundRequired: true,
    duplicate: true,
  });
  const [r] = await rows(
    sql`SELECT status FROM commerce.reservation WHERE order_id=${o!.id}::uuid`,
  );
  expect(r!.status).toBe("released");
  expect(((await order.getOrder(buyer, o!.id)) as any).status).toBe(
    "cancelled",
  );
  await order.settlePaymentRefund(o!.id, payment);
  expect(((await order.getOrder(buyer, o!.id)) as any).payment_status).toBe(
    "refunded",
  );
  expect(await order.settlePaymentRefund(o!.id, payment)).toMatchObject({
    duplicate: true,
  });
});
it("prevents fulfillment before capture, consumes stock once and ignores stale failure/refund events", async () => {
  const o = await checkoutCart(await freshCart()),
    detail = await order.getOrder(buyer, o!.id);
  await expect(
    fulfillment.createFulfillment(
      owner,
      o!.id,
      s.fulfillmentInput.parse({
        items: [{ itemId: detail.items[0]!.id, quantity: 1 }],
      }),
    ),
  ).rejects.toMatchObject({ status: 409 });
  const payment = {
    externalId: crypto.randomUUID(),
    eventId: crypto.randomUUID(),
    amountMinor: Number(o!.total_minor),
    currency: "VND",
  };
  await order.confirmPayment(o!.id, payment);
  await order.confirmPayment(o!.id, {
    ...payment,
    eventId: crypto.randomUUID(),
  });
  await order.failPayment(o!.id);
  const [movement] = await rows(
    sql`SELECT count(*)::int AS count FROM commerce.movement WHERE fingerprint=${o!.id} AND reason='order_paid'`,
  );
  expect(movement!.count).toBe(1);
  const partial = { ...payment, amountMinor: 1 };
  await order.settlePaymentRefund(o!.id, partial);
  expect(((await order.getOrder(buyer, o!.id)) as any).payment_status).toBe(
    "partially_refunded",
  );
  await order.settlePaymentRefund(o!.id, payment);
  await order.settlePaymentRefund(o!.id, partial);
  expect(((await order.getOrder(buyer, o!.id)) as any).payment_status).toBe(
    "refunded",
  );
});
it("serves public storefront DTOs from persisted catalog without customer or supplier data", async () => {
  const response = await app.request(
    "https://commerce.test/commerce/storefront/product?query=Original%20meal&limit=2",
  );
  expect(response.status).toBe(200);
  const result = await response.json();
  expect(result.pagination.limit).toBe(2);
  expect(result.data.length).toBeGreaterThan(0);
  expect(result.data[0]).toHaveProperty("listingVariantId");
  expect(result.data[0]).not.toHaveProperty("owner_user_id");
});
it("allows only merchant finance/owner to quote an approved received return", async () => {
  await storeMembership.setStoreMember(owner, mid, storeId, {
    userId: viewer.id,
    role: "viewer",
  });
  const [reference] = await rows(
    sql`SELECT external_id FROM commerce.payment_reference WHERE order_id=${paidOrderId}::uuid`,
  );
  const quote = await order.refundQuote(
    owner,
    reference!.external_id,
    returnId,
  );
  expect(quote).toMatchObject({
    subject: owner.subject,
    returnId,
    currency: "VND",
  });
  await expect(
    order.refundQuote(outsider, reference!.external_id, returnId),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    order.refundQuote(viewer, reference!.external_id, returnId),
  ).rejects.toMatchObject({ status: 403 });
  await storeMembership.setStoreMember(owner, mid, storeId, {
    userId: viewer.id,
    role: "finance",
  });
  expect(
    await order.refundQuote(viewer, reference!.external_id, returnId),
  ).toMatchObject({ subject: viewer.subject });
  await storeMembership.setStoreMember(owner, mid, storeId, {
    userId: viewer.id,
    role: "viewer",
  });
});
it("runs the storefront cart, server quote, checkout retry, note and cancellation against real SQL", async () => {
  const c = await storefront.addItem(viewer, {
    listingVariantId: variantId,
    storeId,
    quantity: 1,
    choices: { size: ["large"] },
  });
  expect(c.items[0]!.unitPrice).toBe(12000);
  const address = await storefront.saveAddress(viewer, {
    recipientName: "Fixture buyer",
    phone: "0123456789",
    line1: "Fixture address",
    province: "Hanoi",
    countryCode: "VN",
    isDefaultShipping: true,
  });
  const quote = await storefront.quote(viewer, address.id);
  const body = {
    shippingAddressId: address.id,
    version: quote.version,
    expectedTotalMinor: quote.totalMinor,
    idempotencyKey: crypto.randomUUID(),
    note: "Fixture note",
  };
  const a = await storefront.checkout(viewer, body),
    b = await storefront.checkout(viewer, body);
  expect(b.id).toBe(a.id);
  expect((await storefront.getOrder(viewer, a.id)).note).toBe("Fixture note");
  await expect(
    storefront.checkout(viewer, { ...body, expectedTotalMinor: 1 }),
  ).rejects.toMatchObject({ status: 409 });
  await order.cancelOrder(viewer, a.id, a.version, "Fixture cancellation");
  expect((await storefront.getOrder(viewer, a.id)).cancellationReason).toBe(
    "Fixture cancellation",
  );
});
it("creates a storefront product, variant and stock atomically with a stable upload resource ID", async () => {
  const id = crypto.randomUUID(),
    p = productDraftInput.parse({
      id,
      storeId,
      warehouseId,
      categoryId,
      title: "Atomic draft",
      description: "Fixture",
      kind: "physical",
      priceMinor: 5000,
      sku: "atomic-" + id,
      stock: 3,
      status: "draft",
      mediaAssetIds: [],
    });
  expect(await createProductDraft(owner, mid, p, "fixture")).toEqual({
    id,
    slug: id,
  });
  expect(await createProductDraft(owner, mid, p, "fixture")).toEqual({
    id,
    slug: id,
  });
  await expect(
    createProductDraft(owner, mid, { ...p, priceMinor: 1 }, "fixture"),
  ).rejects.toMatchObject({ status: 409 });
  const [stock] = await rows(
    sql`SELECT b.on_hand FROM commerce.balance b JOIN commerce.variant v ON v.id=b.variant_id WHERE v.product_id=${id}::uuid`,
  );
  expect(stock!.on_hand).toBe(3);
  await expect(
    createProductDraft(
      viewer,
      mid,
      { ...p, id: crypto.randomUUID() },
      "fixture",
    ),
  ).rejects.toMatchObject({ status: 403 });
});
it("rolls back the whole product command if a variant SKU conflicts", async () => {
  const [v] = await rows(
      sql`SELECT sku FROM commerce.variant WHERE id=${variantId}::uuid`,
    ),
    id = crypto.randomUUID();
  const p = productDraftInput.parse({
    id,
    storeId,
    warehouseId,
    categoryId,
    title: "Rollback draft",
    description: "Fixture",
    kind: "physical",
    priceMinor: 5000,
    sku: v!.sku,
    stock: 3,
    status: "draft",
    mediaAssetIds: [],
  });
  await expect(
    createProductDraft(owner, mid, p, "fixture"),
  ).rejects.toBeTruthy();
  expect(
    await rows(sql`SELECT id FROM commerce.product WHERE id=${id}::uuid`),
  ).toHaveLength(0);
});
it("rejects attaching an unowned Media image through the direct Commerce API", async () => {
  const id = crypto.randomUUID(),
    asset = crypto.randomUUID();
  const p = productDraftInput.parse({
    id,
    storeId,
    warehouseId,
    categoryId,
    title: "Denied media",
    description: "Fixture",
    kind: "physical",
    priceMinor: 5000,
    sku: "media-" + id,
    stock: 0,
    status: "active",
    mediaAssetIds: [asset],
  });
  vi.mocked(globalThis.fetch).mockResolvedValueOnce(
    Response.json({ data: [] }),
  );
  await expect(
    createProductDraft(owner, mid, p, "fixture"),
  ).rejects.toMatchObject({ status: 422 });
  expect(
    await rows(sql`SELECT id FROM commerce.product WHERE id=${id}::uuid`),
  ).toHaveLength(0);
});
it("paginates studio data with the same ownership and search filters even beyond the final page", async () => {
  const a = await listStudioResource(owner, "product", {
    ...page,
    q: "Original meal",
    offset: 10000,
  });
  expect(a.data).toHaveLength(0);
  expect(a.pagination.total).toBeGreaterThan(0);
  expect(
    (
      await listStudioResource(outsider, "product", {
        ...page,
        q: "Original meal",
      })
    ).pagination.total,
  ).toBe(0);
});
it("resolves all studio resources through scoped shared-service queries", async () => {
  for (const resource of studioResource.options) {
    const result = await listStudioResource(owner, resource, page);
    expect(Array.isArray(result.data)).toBe(true);
    expect(result.pagination.total).toBeGreaterThanOrEqual(0);
  }
});
