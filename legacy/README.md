# Gorth Commerce

Shared Commerce API for Marketplace and Restaurant. Nitro 3 / H3, TypeScript, Drizzle ORM and PostgreSQL. All maintained source is at the repository root: `app`, `routes`, `controllers`, `services`, `middlewares`, `schemas`, `database`, `types`, `utils`, `lib`, `tests`, `scripts`.

## Modules

Catalog (products, variants, SKU, category trees, typed attributes, menu options), Merchant (businesses, stores/branches, shared roles), Customer (SSO identity projection, private profile and address), Cart, Order (checkout, cancellation, return and refund coordination), Inventory (warehouses, holds, adjustments and movement), Fulfillment (packing/shipping/tracking), Pricing (prices, voucher/promotion, configured taxes).

Commerce owns these business records. Media owns file bytes and assets; Resource owns reviews/interactions; Payment owns actual charges/refunds; Billing owns subscriptions; Notify/Discovery/Insight own their respective platforms. Commerce keeps external IDs and transactional integration events, not copies of their storage/provider implementations.

## Run

Dependencies were already installed when this service was implemented. No dependency installation is required by this change. Configure `.env.local` following `.env.example`, then:

```sh
bun run database:migrate
bun run test
bun run test:cloud
bun run typecheck
bun run build
bun run dev
```

Development port: **5059**. Health: `GET /health`. API base: `/commerce` (no `/api` prefix).

Database migration is transactional, checksum tracked, advisory locked and limited to schema `commerce`. It checks that columns outside this schema are unchanged. Cloud tests create random UUID fixtures and delete only those fixtures; they mock external SSO keys/profile responses and do not call payment/email providers.

## SSO and roles

Set `NITRO_PUBLIC_AUTH_URL` to the actual SSO origin, e.g. `https://gorth-auth.vercel.app`, and `NITRO_PUBLIC_SERVICE_URL` to this service's registered OAuth audience. Production origins require HTTPS; localhost HTTP is allowed for development.

Register the Commerce resource in SSO. Existing user clients are mapped explicitly:

| Client ID                                  | Required scopes                         |
| ------------------------------------------ | --------------------------------------- |
| `gorth-online-marketplace-solution`        | `marketplace:read`, `marketplace:write` |
| `gorth-restaurant-chain-management-system` | `restaurant:read`, `restaurant:write`   |

Bearer JWT verification uses **native Better Auth OAuth helpers**, JWKS, issuer, audience, `at+jwt` type, approved algorithms, expiration and scope/client binding. Maximum token lifetime: 600 seconds. Login remains owned by SSO; Commerce stores only an internal Organization selection context. Its private native Organization plugin host does not expose core auth endpoints or return a login token. If the managed Restaurant client has another ID, update the single client registry in `lib/auth/verification.ts` after confirming its SSO registration; do not add fallback client aliases.

`commerce.user` stores one local ID per SSO subject, with email/name/status refreshed through verified UserInfo at most once per ten minutes. Customer is a one-to-one business profile, not another identity account. OAuth/SSO roles never grant merchant permissions.

Membership now uses native-shaped `organization`, `member`, `team`, `team_member` and `invitation` tables. Org roles are owner/admin/member; team roles include member/manager/staff and functional roles. Owner/admin manage every branch without team assignments. Invitations default to member; branch managers cannot promote themselves or grant manager/admin roles. Native Organization APIs and guarded business extensions are described in the full [English report](docs/better-auth-organization.en.md) and [Vietnamese report](docs/better-auth-organization.vi.md).

| Role        | Additional module permissions                      |
| ----------- | -------------------------------------------------- |
| manager     | All permitted operations in assigned branches; manage ordinary branch members |
| staff       | Order read and fulfillment in assigned branches |
| catalog     | Read the org-shared catalog from an assigned branch; org admin owns global edits |
| inventory   | Warehouse, stock and movement in assigned branches |
| fulfillment | Packing, shipping and delivery in assigned branches |
| finance     | Return/refund approval and procurement in assigned branches; global settings stay org-admin-only |
| support     | Order visibility and unpaid cancellation in assigned branches |
| viewer      | Read-only lists in assigned branches |

Authenticated buyers need no merchant membership for published catalog, their own carts, addresses and orders. Account and merchant boundaries are rechecked server-side in transactions.

## API guide

All protected endpoints require `Authorization: Bearer <SSO-access-token>`. Browser applications should forward it from their backend; never expose server credentials to browser code. JSON request schemas are in `schemas/commerce.ts`; unknown fields are rejected. UUIDs are service-owned identifiers, not IDs from another app's database.

Responses use `{ "data": ... }`; paged lists also include `pagination` (`limit`, `offset`, `returned`, `hasMore`, `nextOffset`). `hasMore` is a page-size hint: a final empty page is possible. Supported list inputs are bounded `limit`, `offset`, and keyword `q`; keyword search applies where the corresponding service query defines it. Money is integer **minor units**, with no floating-point currency arithmetic. `basisPoints: 1000` represents 10%, not a legal tax-rate recommendation.

| Module      | Endpoints                                                                                                                                                           |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity    | `GET /commerce/user/me`                                                                                                                                             |
| Merchant    | `GET/POST /commerce/merchant`; `PUT /commerce/merchant/:merchantId`                                                                                                 |
| Membership  | `GET/PUT /commerce/merchant/:merchantId/member`                                                                                                                     |
| Branch membership | `GET/PUT /commerce/merchant/:merchantId/store/:storeId/member`; `GET .../store/:storeId/access?permission=read` |
| Store       | `GET/POST /commerce/merchant/:merchantId/store`; `PUT .../store/:id`                                                                                                |
| Customer    | `GET/PUT /commerce/customer`; `GET/POST /commerce/customer/address`; `PUT/DELETE .../address/:id`                                                                   |
| Category    | `GET/POST /commerce/merchant/:merchantId/category`; `PUT .../category/:id`                                                                                          |
| Attribute   | `GET/POST /commerce/merchant/:merchantId/attribute`                                                                                                                 |
| Product     | `GET/POST /commerce/merchant/:merchantId/product`; `GET/PATCH .../product/:id`; `GET .../studio/product` includes drafts                                            |
| Variant     | `POST /commerce/merchant/:merchantId/variant`; `PATCH .../variant/:id`                                                                                              |
| Inventory   | `GET/POST /commerce/merchant/:merchantId/warehouse`; `GET .../inventory`; `POST .../inventory/adjust`; `GET .../inventory/movement`                                 |
| Pricing     | `GET/POST /commerce/merchant/:merchantId/tax`; `PUT .../tax/:id`; equivalent promotion routes                                                                       |
| Activation  | `PATCH /commerce/merchant/:merchantId/:resource/:id/state`, resource is `store`, `warehouse`, `category`, `tax` or `promotion`                                      |
| Cart        | `POST /commerce/merchant/:merchantId/cart`; `GET /commerce/cart/:id`; `POST .../cart/:id/item`; `PUT/DELETE .../cart/:id/item/:itemId`; `POST /commerce/cart/quote` |
| Checkout    | `POST /commerce/checkout`                                                                                                                                           |
| Order       | `GET /commerce/order`; `GET /commerce/order/:id`; `GET /commerce/merchant/:merchantId/order`; `POST .../order/:id/cancel`                                           |
| Fulfillment | `POST /commerce/order/:id/fulfillment`; `PATCH /commerce/fulfillment/:id`                                                                                           |
| Return      | `POST /commerce/order/:id/return`; `PATCH /commerce/return/:id`                                                                                                     |

### Checkout example

Create a cart for a store; add/update items using the current cart `version`. A line selects a variant and validated option codes, never a client-supplied price. Ask `/commerce/cart/quote` for current totals, then submit:

```json
{
  "cartId": "<uuid>",
  "version": 2,
  "delivery": "delivery",
  "addressId": "<owned-address-uuid>",
  "voucher": "OPTIONAL_CODE",
  "expectedTotalMinor": 13700,
  "idempotencyKey": "unique-checkout-command"
}
```

Server recalculates every line, selected option, discount, configured tax and delivery fee. Wrong/stale totals return `409 price_changed`; wrong versions return `409 version_conflict`. Repeating the same checkout key/payload returns the same order; changing that payload returns `409 idempotency_conflict`. A cart converts once. The entire checkout rolls back on stock or promotion failure.

Holds last 15 minutes. Allocation may split a line across active warehouses of the same merchant/store. Per-merchant transaction locking serializes membership changes, stock, checkout, promotion usage, payment and fulfillment. This favors correctness and is a scaling limit for very large merchants; benchmark before replacing it with finer locks.

Pricing applies one promotion at a time: an explicit valid voucher selects that voucher; otherwise the best eligible automatic discount is chosen. Limits and per-customer usage include unpaid held orders and are released on cancellation/expiry. Redeemed promotion terms are immutable; deactivate and create a new promotion instead. Prices, tax rules, addresses and options are snapshotted on orders so future edits do not rewrite issued orders. Inclusive tax is extracted, exclusive tax added after discounts; shipping is not taxed by this implementation. This is a configurable calculation policy, not a complete jurisdictional tax engine.

### Payment, fulfillment and returns

Default flow: `awaiting_payment → confirmed → processing → completed`, or unpaid `cancelled/expired`. This release implements prepaid checkout, not COD, POS pay-later, marketplace escrow or split settlement. Kitchen/table operations stay in Restaurant. Actual collection/refund/provider signature verification stays in Payment.

Payment confirms exact amount/currency through the machine endpoint. Commerce then consumes held inventory once. Fulfillment cannot exceed ordered quantities; transitions are `packing → shipped → delivered`, with cancellation only while packing. Completion requires every line delivered.

A buyer may request a delivered quantity for return within 30 days from order creation. Finance/owner/admin approves or rejects; marking an approved return received restocks its original warehouse allocation once. Refund amount is the proportional goods/tax/discount share; shipping is non-refundable here. Rounding cannot cause accepted refunds to exceed the paid goods balance. Exchanges use return + a new order, not an automatic replacement shipment.

Verified payment arriving after cancellation/expiry is recorded as `refund_pending`, with a durable `commerce.payment.refund_required` event. It never revives the order or consumes released stock. A trusted Payment consumer must execute the refund and acknowledge it through the order refund endpoint. Amount/reference mismatch is rejected; no provider action is performed by Commerce itself.

## Backend integration and worker

Grant these scopes only to the existing confidential backend client that owns the corresponding integration; do not grant them to user clients:

| Endpoint                                                     | Scope                   | Intended caller                                    |
| ------------------------------------------------------------ | ----------------------- | -------------------------------------------------- |
| `POST /commerce/order/:id/payment`                           | `commerce:payment:sync` | Payment integration after verified collection      |
| `POST /commerce/return/:id/refund`                           | `commerce:payment:sync` | Payment integration after goods refund             |
| `POST /commerce/order/:id/refund`                            | `commerce:payment:sync` | Payment integration after a late-payment refund    |
| `POST /commerce/maintenance/expire`                          | `commerce:maintenance`  | Commerce scheduler                                 |
| `POST /commerce/event/claim`, `POST /commerce/event/:id/ack` | `commerce:event:read`   | Managed Notify/Discovery/Insight/Payment consumers |

All use this service's registered audience. Machine tokens require `sub === client_id`, no user `sid`, no Cookie/Origin/Sec-Fetch browser context, and valid SSO signature/scope/TTL. Payment bodies use external transaction/event identifiers, amount and currency; external IDs may be opaque provider/service strings. They are references, not another payment-provider ledger.

Outbox records are committed with domain writes. Claim returns a maximum of 100 events, each with `lease_id`; ACK body is `{ "leaseId": "<uuid>" }`. Lease lasts 60 seconds, stale/foreign ACK is rejected. Unacknowledged events are redelivered after lease expiry, separately for each consumer client ID. Consumers must deduplicate by event ID. This avoids timestamp-cursor gaps when independent transactions commit out of order. Event retention is currently operator-managed; there is no automatic purge/dead-letter dashboard.

Set `NITRO_OAUTH_CLIENT_ID`, `NITRO_OAUTH_CLIENT_SECRET`, and `NITRO_OAUTH_TOKEN_ENDPOINT_AUTH_METHOD` for the existing confidential Commerce client, then run:

```sh
bun run worker
# Or one scheduler pass
bun run worker --once
```

Worker requests a native client-credentials grant and expires up to 50 due orders per tick, every 30 seconds. No cron secret or additional worker client family is introduced. Expiration is not automatic unless this worker or an external OAuth-authenticated scheduler is running.

## Validation status and integration boundary

See [implementation report](docs/commerce-implementation.vi.md) and [org/branch membership verification](docs/org-store-membership.vi.md) for actual cloud/build results. External SSO issuance, Payment provider actions, Media ownership/ready state and full UI journeys in the two apps are not asserted by the database tests.

Only this repository was changed. Marketplace, Restaurant, SSO and the seven existing services were not migrated or modified. Their adapters must later route shared business operations to Commerce and translate existing merchant/user/product IDs deliberately. Existing duplicated records were not imported or deleted automatically.
