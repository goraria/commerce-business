import {
  pgSchema,
  uuid,
  text,
  timestamp,
  integer,
  bigint,
  boolean,
  jsonb,
  primaryKey,
  unique,
  check,
  index,
  uniqueIndex,
  foreignKey,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
const c = pgSchema("commerce");
export const importReceipts=c.table('import_receipt',{sourceHash:text('source_hash').primaryKey(),summary:jsonb('summary').notNull(),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow()});
const id = () => uuid("id").primaryKey().defaultRandom();
const created = () =>
  timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const money = (name: string) => bigint(name, { mode: "number" });
export const users = c.table("user", {
  id: id(),
  externalUserId: text("external_user_id").notNull().unique(),
  email: text("email").notNull(),
  name: text("name").notNull(),
  status: text("status").notNull().default("active"),
  syncedAt: timestamp("synced_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: created(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export const organizations = c.table("organization", {
  id: id(),
  ownerUserId: uuid("owner_user_id")
    .notNull()
    .references(() => users.id),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique().default(sql`'org-' || gen_random_uuid()::text`),
  logo: text("logo"),
  metadata: text("metadata"),
  businessKind:text("business_kind").notNull().default("retail"),
  currency: text("currency").notNull(),
  status: text("status").notNull().default("active"),
  createdAt: created(),
});
export const members = c.table(
  "member",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    role: text("role").notNull().default("member"),
    createdAt: created(),
  },
  (t) => [unique("commerce_member_org_user_unique").on(t.organizationId,t.userId),check("commerce_org_member_role",sql`${t.role} IN('owner','admin','member')`)],
);
export const teams = c.table(
  "team",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    memberCount: integer("member_count").notNull().default(0),
    createdAt: created(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
    code: text("code").notNull().default(sql`'team-' || gen_random_uuid()::text`),
    address: jsonb("address").notNull().default({}),
    deliveryFeeMinor: money("delivery_fee_minor").notNull().default(0),
    active: boolean("active").notNull().default(true),
  },
  (t) => [unique().on(t.organizationId, t.code),unique("commerce_store_org_id_unique").on(t.organizationId,t.id)],
);
export const teamMembers=c.table("team_member",{
  id:id(),organizationId:uuid("organization_id").notNull(),teamId:uuid("team_id").notNull(),userId:uuid("user_id").notNull(),role:text("role").notNull().default("member"),
  membershipKey:text("membership_key").unique(),createdAt:created(),
},t=>[
  unique("commerce_team_member_team_user_unique").on(t.teamId,t.userId),
  foreignKey({columns:[t.organizationId,t.userId],foreignColumns:[members.organizationId,members.userId]}).onDelete("cascade"),
  foreignKey({columns:[t.organizationId,t.teamId],foreignColumns:[teams.organizationId,teams.id]}).onDelete("cascade"),
  index("commerce_store_member_org_user_idx").on(t.organizationId,t.userId),
  check("commerce_store_member_role",sql`${t.role} IN('member','manager','staff','catalog','inventory','fulfillment','finance','support','viewer')`),
]);
export const invitations=c.table("invitation",{
  id:id(),organizationId:uuid("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),
  email:text("email").notNull(),role:text("role").notNull().default("member"),status:text("status").notNull().default("pending"),
  teamId:text("team_id"),inviterId:uuid("inviter_id").notNull().references(()=>users.id),
  expiresAt:timestamp("expires_at",{withTimezone:true}).notNull(),createdAt:created(),
},t=>[index("commerce_invitation_org_email_idx").on(t.organizationId,t.email),check("commerce_invitation_role",sql`${t.role}='member'`),check("commerce_invitation_status",sql`${t.status} IN('pending','accepted','rejected','canceled')`)]);
export const sessions=c.table("session",{
  id:id(),token:text("token").notNull().unique(),userId:uuid("user_id").notNull().references(()=>users.id,{onDelete:"cascade"}),
  expiresAt:timestamp("expires_at",{withTimezone:true}).notNull(),createdAt:created(),updatedAt:timestamp("updated_at",{withTimezone:true}).notNull().defaultNow(),
  ipAddress:text("ip_address"),userAgent:text("user_agent"),
  activeOrganizationId:uuid("active_organization_id").references(()=>organizations.id,{onDelete:"set null"}),
  activeTeamId:uuid("active_team_id").references(()=>teams.id,{onDelete:"set null"}),
  contextKey:text("context_key").notNull().unique(),
});
// Core adapter tables required by Better Auth. Commerce does not expose core
// authentication endpoints or populate provider credentials/passwords here.
export const accounts=c.table("account",{
  id:id(),accountId:text("account_id").notNull(),providerId:text("provider_id").notNull(),
  userId:uuid("user_id").notNull().references(()=>users.id,{onDelete:"cascade"}),
  accessToken:text("access_token"),refreshToken:text("refresh_token"),idToken:text("id_token"),
  accessTokenExpiresAt:timestamp("access_token_expires_at",{withTimezone:true}),refreshTokenExpiresAt:timestamp("refresh_token_expires_at",{withTimezone:true}),
  scope:text("scope"),password:text("password"),createdAt:created(),updatedAt:timestamp("updated_at",{withTimezone:true}).notNull().defaultNow(),
});
export const verifications=c.table("verification",{
  id:id(),identifier:text("identifier").notNull(),value:text("value").notNull(),expiresAt:timestamp("expires_at",{withTimezone:true}).notNull(),
  createdAt:created(),updatedAt:timestamp("updated_at",{withTimezone:true}).notNull().defaultNow(),
});
export const customers = c.table("customer", {
  id: id(),
  userId: uuid("user_id")
    .notNull()
    .unique()
    .references(() => users.id),
  phone: text("phone"),
  preferences: jsonb("preferences").notNull().default({}),
});
export const addresses = c.table(
  "address",
  {
    id: id(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    recipient: text("recipient").notNull(),
    phone: text("phone").notNull(),
    line1: text("line1").notNull(),
    city: text("city").notNull(),
    country: text("country").notNull(),
    postalCode: text("postal_code"),
    isDefault: boolean("is_default").notNull().default(false),
  },
  (t) => [
    uniqueIndex("commerce_address_default_idx")
      .on(t.customerId)
      .where(sql`${t.isDefault}`),
  ],
);
export const categories = c.table(
  "category",
  {
    id: id(),
    merchantId: uuid("merchant_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    parentId: uuid("parent_id"),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    active: boolean("active").notNull().default(true),
  },
  (t) => [unique().on(t.merchantId, t.slug)],
);
export const attributes = c.table(
  "attribute",
  {
    id: id(),
    merchantId: uuid("merchant_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    name: text("name").notNull(),
    kind: text("kind").notNull(),
    choices: jsonb("choices").notNull().default([]),
  },
  (t) => [unique().on(t.merchantId, t.code)],
);
export const products = c.table(
  "product",
  {
    id: id(),
    merchantId: uuid("merchant_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id"),
    title: text("title").notNull(),
    slug:text('slug').unique(),
    creationFingerprint:text('creation_fingerprint'),
    description: text("description").notNull().default(""),
    kind: text("kind").notNull(),
    status: text("status").notNull().default("draft"),
    mediaAssetIds: jsonb("media_asset_ids").notNull().default([]),
    optionGroups: jsonb("option_groups").notNull().default([]),
    version: integer("version").notNull().default(1),
    createdAt: created(),
  },
  (t) => [
    index("commerce_product_merchant_idx").on(
      t.merchantId,
      t.status,
      t.createdAt,
      t.id,
    ),
  ],
);
export const variants = c.table(
  "variant",
  {
    id: id(),
    merchantId: uuid("merchant_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    sku: text("sku").notNull(),
    title: text("title").notNull(),
    priceMinor: money("price_minor").notNull(),
    stockManaged: boolean("stock_managed").notNull().default(true),
    attributes: jsonb("attributes").notNull().default({}),
    active: boolean("active").notNull().default(true),
    version: integer("version").notNull().default(1),
  },
  (t) => [
    unique().on(t.merchantId, t.sku),
    index("commerce_variant_product_idx").on(t.productId),
    check("variant_price_nonnegative", sql`${t.priceMinor} >= 0`),
  ],
);
export const warehouses = c.table("warehouse", {
  id: id(),
  merchantId: uuid("merchant_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  storeId: uuid("store_id")
    .notNull()
    .references(() => teams.id),
  name: text("name").notNull(),
  active: boolean("active").notNull().default(true),
});
export const balances = c.table(
  "balance",
  {
    warehouseId: uuid("warehouse_id")
      .notNull()
      .references(() => warehouses.id, { onDelete: "cascade" }),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => variants.id, { onDelete: "cascade" }),
    onHand: integer("on_hand").notNull().default(0),
    reserved: integer("reserved").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.warehouseId, t.variantId] }),
    check(
      "balance_valid",
      sql`${t.onHand} >= ${t.reserved} AND ${t.reserved} >= 0`,
    ),
  ],
);
export const movements = c.table(
  "movement",
  {
    id: id(),
    merchantId: uuid("merchant_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    warehouseId: uuid("warehouse_id")
      .notNull()
      .references(() => warehouses.id),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => variants.id),
    quantity: integer("quantity").notNull(),
    reason: text("reason").notNull(),
    commandKey: text("command_key").notNull(),
    fingerprint: text("fingerprint").notNull(),
    createdAt: created(),
  },
  (t) => [unique().on(t.merchantId, t.commandKey)],
);
export const taxes = c.table("tax", {
  id: id(),
  merchantId: uuid("merchant_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  country: text("country").notNull(),
  basisPoints: integer("basis_points").notNull(),
  inclusive: boolean("inclusive").notNull().default(false),
  active: boolean("active").notNull().default(true),
});
export const promotions = c.table(
  "promotion",
  {
    id: id(),
    merchantId: uuid("merchant_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    code: text("code"),
    kind: text("kind").notNull(),
    amount: money("amount").notNull(),
    minSubtotalMinor: money("min_subtotal_minor").notNull().default(0),
    maxDiscountMinor: money("max_discount_minor"),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    limit: integer("limit"),
    perCustomerLimit: integer("per_customer_limit").notNull().default(1),
    used: integer("used").notNull().default(0),
    active: boolean("active").notNull().default(true),
  },
  (t) => [unique().on(t.merchantId, t.code)],
);
export const carts = c.table("cart", {
  id: id(),
  merchantId: uuid("merchant_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  storeId: uuid("store_id")
    .notNull()
    .references(() => teams.id),
  customerId: uuid("customer_id")
    .notNull()
    .references(() => customers.id),
  status: text("status").notNull().default("active"),
  version: integer("version").notNull().default(1),
  createdAt: created(),
});
export const cartItems = c.table(
  "cart_item",
  {
    id: id(),
    cartId: uuid("cart_id")
      .notNull()
      .references(() => carts.id, { onDelete: "cascade" }),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => variants.id),
    quantity: integer("quantity").notNull(),
    choices: jsonb("choices").notNull().default({}),
  },
  (t) => [index("commerce_cart_item_cart_idx").on(t.cartId)],
);
export const orders = c.table(
  "order",
  {
    id: id(),
    merchantId: uuid("merchant_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    storeId: uuid("store_id")
      .notNull()
      .references(() => teams.id),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id),
    cartId: uuid("cart_id")
      .notNull()
      .unique()
      .references(() => carts.id),
    currency: text("currency").notNull(),
    status: text("status").notNull().default("awaiting_payment"),
    paymentStatus: text("payment_status").notNull().default("unpaid"),
    refundReference: text("refund_reference").unique(),
    refundedMinor: money('refunded_minor').notNull().default(0),
    note:text('note'),cancellationReason:text('cancellation_reason'),
    subtotalMinor: money("subtotal_minor").notNull(),
    discountMinor: money("discount_minor").notNull(),
    taxMinor: money("tax_minor").notNull(),
    shippingMinor: money("shipping_minor").notNull(),
    totalMinor: money("total_minor").notNull(),
    address: jsonb("address").notNull(),
    pricingSnapshot: jsonb("pricing_snapshot").notNull(),
    promotionId: uuid("promotion_id").references(() => promotions.id),
    idempotencyKey: text("idempotency_key").notNull(),
    fingerprint: text("fingerprint").notNull(),
    version: integer("version").notNull().default(1),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: created(),
  },
  (t) => [
    unique().on(t.customerId, t.merchantId, t.idempotencyKey),
    index("commerce_order_due_idx")
      .on(t.expiresAt, t.id)
      .where(sql`${t.status}='awaiting_payment'`),
    index("commerce_order_customer_idx").on(t.customerId, t.createdAt, t.id),
    index("commerce_order_merchant_idx").on(t.merchantId, t.createdAt, t.id),
  ],
);
export const orderItems = c.table("order_item", {
  id: id(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  variantId: uuid("variant_id")
    .notNull()
    .references(() => variants.id),
  sku: text("sku").notNull(),
  title: text("title").notNull(),
  quantity: integer("quantity").notNull(),
  unitMinor: money("unit_minor").notNull(),
  choices: jsonb("choices").notNull(),
  stockManaged: boolean("stock_managed").notNull(),
});
export const reservations = c.table(
  "reservation",
  {
    id: id(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => orderItems.id, { onDelete: "cascade" }),
    warehouseId: uuid("warehouse_id")
      .notNull()
      .references(() => warehouses.id),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => variants.id),
    quantity: integer("quantity").notNull(),
    status: text("status").notNull().default("reserved"),
  },
  (t) => [index("commerce_reservation_order_idx").on(t.orderId, t.status)],
);
export const statusEvents = c.table("status_event", {
  id: id(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  actorId: uuid("actor_id").references(() => users.id),
  status: text("status").notNull(),
  createdAt: created(),
});
export const payments = c.table("payment_reference", {
  id: id(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  externalId: text("external_id").notNull().unique(),
  eventId: text("event_id").notNull().unique(),
  amountMinor: money("amount_minor").notNull(),
  currency: text("currency").notNull(),
  createdAt: created(),
});
export const fulfillments = c.table("fulfillment", {
  id: id(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("packing"),
  carrier: text("carrier"),
  trackingCode: text("tracking_code"),
  version: integer("version").notNull().default(1),
  events: jsonb("events").notNull().default([]),
  createdAt: created(),
});
export const fulfillmentItems = c.table(
  "fulfillment_item",
  {
    fulfillmentId: uuid("fulfillment_id")
      .notNull()
      .references(() => fulfillments.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => orderItems.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull(),
  },
  (t) => [primaryKey({ columns: [t.fulfillmentId, t.itemId] })],
);
export const returns = c.table("return_request", {
  id: id(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  itemId: uuid("item_id")
    .notNull()
    .references(() => orderItems.id),
  quantity: integer("quantity").notNull(),
  reason: text("reason").notNull(),
  status: text("status").notNull().default("requested"),
  version: integer("version").notNull().default(1),
  refundAmountMinor: money("refund_amount_minor"),
  refundReference: text("refund_reference").unique(),
  createdAt: created(),
});
export const outbox = c.table(
  "outbox",
  {
    id: id(),
    merchantId: uuid("merchant_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    resourceId: uuid("resource_id").notNull(),
    payload: jsonb("payload").notNull().default({}),
    createdAt: created(),
  },
  (t) => [index("commerce_event_order_idx").on(t.createdAt, t.id)],
);
export const eventDeliveries = c.table(
  "event_delivery",
  {
    consumer: text("consumer").notNull(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => outbox.id, { onDelete: "cascade" }),
    leaseId: uuid("lease_id").notNull(),
    leaseUntil: timestamp("lease_until", { withTimezone: true }).notNull(),
    acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
    attempts: integer("attempts").notNull().default(1),
  },
  (t) => [primaryKey({ columns: [t.consumer, t.eventId] })],
);
export const suppliers=c.table("supplier",{
 // Supplier contacts belong to Commerce, not to the Restaurant identity model.
 id:id(),merchantId:uuid("merchant_id").notNull().references(()=>organizations.id),name:text().notNull(),contact:text().notNull().default(""),email:text(),phone:text(),address:text().notNull().default(""),active:boolean().notNull().default(true),version:integer().notNull().default(1)
},t=>[index("commerce_supplier_merchant_idx").on(t.merchantId,t.id),check("supplier_version_check",sql`${t.version}>0`)]);
export const purchases=c.table("purchase",{
 id:id(),merchantId:uuid("merchant_id").notNull().references(()=>organizations.id),supplierId:uuid("supplier_id").notNull().references(()=>suppliers.id),warehouseId:uuid("warehouse_id").notNull().references(()=>warehouses.id),status:text().notNull().default("draft"),currency:text().notNull(),totalMinor:money("total_minor").notNull(),note:text().notNull().default(""),commandKey:text("command_key").notNull(),fingerprint:text().notNull(),createdAt:created(),version:integer().notNull().default(1)
},t=>[unique().on(t.merchantId,t.commandKey),check("purchase_status_check",sql`${t.status} IN('draft','sent','received','cancelled')`),check("purchase_total_check",sql`${t.totalMinor} BETWEEN 0 AND 1000000000000`),check("purchase_version_check",sql`${t.version}>0`)]);
export const purchaseItems=c.table("purchase_item",{
 id:id(),purchaseId:uuid("purchase_id").notNull().references(()=>purchases.id,{onDelete:"cascade"}),variantId:uuid("variant_id").notNull().references(()=>variants.id),quantity:integer().notNull(),unitCostMinor:money("unit_cost_minor").notNull()
},t=>[unique().on(t.purchaseId,t.variantId),check("purchase_item_quantity_check",sql`${t.quantity} BETWEEN 1 AND 1000000`),check("purchase_item_cost_check",sql`${t.unitCostMinor} BETWEEN 0 AND 1000000000000`)]);
export const loyaltyPrograms=c.table("loyalty_program",{
 merchantId:uuid("merchant_id").primaryKey().references(()=>organizations.id,{onDelete:"cascade"}),name:text().notNull(),spendMinorPerPoint:money("spend_minor_per_point").notNull(),rewardPoints:integer("reward_points").notNull(),rewardLabel:text("reward_label").notNull(),active:boolean().notNull().default(true),startsAt:timestamp("starts_at",{withTimezone:true}).notNull().defaultNow(),version:integer().notNull().default(1)
},t=>[check("loyalty_rate_check",sql`${t.spendMinorPerPoint} BETWEEN 1 AND 1000000000000`),check("loyalty_reward_points_check",sql`${t.rewardPoints} BETWEEN 1 AND 1000000000`),check("loyalty_program_version_check",sql`${t.version}>0`)]);
export const loyaltyRewards=c.table("loyalty_reward",{
 id:id(),merchantId:uuid("merchant_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),customerId:uuid("customer_id").notNull().references(()=>customers.id),points:integer().notNull(),label:text().notNull(),status:text().notNull().default("pending"),commandKey:text("command_key").notNull(),createdAt:created(),version:integer().notNull().default(1)
},t=>[unique().on(t.merchantId,t.customerId,t.commandKey),index("commerce_loyalty_reward_customer_idx").on(t.merchantId,t.customerId),check("loyalty_points_check",sql`${t.points}>0`),check("loyalty_reward_status_check",sql`${t.status} IN('pending','fulfilled','cancelled')`),check("loyalty_reward_version_check",sql`${t.version}>0`)]);
