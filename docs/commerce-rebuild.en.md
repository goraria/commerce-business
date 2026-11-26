# Commerce rebuild: IAM owned by SSO

Verified 2026-11-04. Changes are confined to Commerce and the explicitly authorized SSO authorization/team-role support. Marketplace, Restaurant, other applications, dependencies and lockfiles were not changed.

## Delivered

- Archived 117 pre-rebuild source, migration, configuration, documentation and test files under `legacy/`. All SHA-256 hashes match. Secrets, installed dependencies, generated output and lockfiles are excluded. This is a source archive, not a database backup.
- Removed the private Better Auth host, organization/team/member/invitation/active-context modules and APIs from the active Commerce runtime.
- Preserved Catalog, commercial merchant/store profiles, Customer/address, Cart, Order/cancellation/return/refund coordination, Inventory/reservations/movements, Fulfillment/tracking, Pricing/tax/promotion, Procurement, Loyalty, Studio/Storefront, Media references and platform integration outbox.
- Retained `commerce.user` solely as the SSO subject projection used by commercial records. `merchant_profile` and `store_profile` contain business attributes and external SSO references, not memberships or authentication state.

## Authorization contract

Commerce retains the existing native `better-auth/oauth2` bearer verifier: issuer, JWKS, audience, client, scope, token type and lifetime checks. It does not issue sessions/tokens.

Each authenticated user request then calls the **Gorth SSO extension** `GET /external/organization/authorization` using the existing bearer, `x-oauth-resource` and `x-oauth-client-id`. This is an application-owned endpoint, not a stock Better Auth endpoint. SSO verifies the token with native Better Auth OAuth modules, checks the live resource/client registry and reads canonical SSO memberships.

The response contains `subject`, `audience` and resource-bound `authorization_details` carrying organization/team/action capabilities. These details are returned by the API; existing tokens are not assumed to contain custom authorization claims. Commerce uses a fixed configured SSO URL, forwards no cookie, follows no redirects, bounds the response and does not cache authority snapshots. Missing, malformed, mismatched or unavailable authority fails closed.

SSO rejects browser/cookie requests, machine tokens at the user endpoint, invalid client/resource/scope bindings, inactive users and bans. Supported application IDs match the existing Commerce verifier: `gorth-online-marketplace-solution` and `gorth-restaurant-chain-management-system`.

SSO continues to own native `/auth/organization/*` APIs for organizations, teams, memberships, invitations, ownership transfer and active context. Commerce does not proxy or reimplement them. The added SSO plugin endpoint `/auth/organization/update-team-member-role` uses native session middleware and strict `{teamId,userId,role}` validation. `teamMember.role` defaults to `member`, rejects arbitrary creation input and records authorized updates in a transactional audit entry.

| SSO authority | Commercial effect |
|---|---|
| Organization owner/admin | Organization-wide operations and every branch without team membership; exact org/team pair proofs for store creation |
| Team manager | Assigned branch management; team authority does not become authority over organization-wide configuration/catalog writes |
| Staff/functional roles | Exact branch actions for order, inventory, finance, fulfillment, etc. |
| Viewer | Permitted lists only; no mutations or restricted inventory/finance cost data |
| Organization member without a team | No implicit branch operating authority |
| Buyer | Published catalog and own cart/address/order through existing business ownership rules |

An organization admin may assign a manager. A manager may change ordinary roles of existing members in the same team, but cannot update their own role, grant manager, or replace managers/admins. SSO owns role-to-capability policy; Commerce checks actions against the actual merchant/store/order/warehouse. Membership revocation affects the next request's snapshot. Snapshot refresh is not OAuth token introspection; the verifier's existing bounded JWT lifetime still applies.

Official references: [Organization](https://better-auth.com/docs/plugins/organization), [OAuth Provider](https://better-auth.com/docs/plugins/oauth-provider). The business authorization adapter and snapshot endpoint are Gorth integration code; Better Auth does not automatically enforce order/inventory access.

## Applied cloud migrations

Commerce `20261104-external-identity.sql` was committed through `bun run database:migrate`:

1. Renamed business-bearing `organization`/`team` tables to `merchant_profile`/`store_profile` and the store's foreign key to `merchant_id`, preserving commercial IDs and foreign keys.
2. Added nullable unique `sso_organization_id`/`sso_team_id`. Old local IAM IDs are never assumed to be valid SSO IDs.
3. Removed the explicitly approved `member`, `team_member`, `invitation`, `session`, `account`, `verification`, IAM trigger functions and obsolete owner/slug/logo/metadata/member-count fields.
4. Preserved immutable applied migration history/checksums. The runner takes an advisory lock and compares normalized fingerprints of every commercial row and schemas outside Commerce before committing. Commercial data and outside schemas were preserved.

SSO `20261104-commerce-team-role.sql` was committed using `bun database/migrate-commerce-authorization.mjs --apply`. Only the team-member role column/constraint was added; the runner verified unrelated schemas. SSO login/session schemas were not changed.

IAM removal is an intentional breaking migration. Reverting source does not restore deleted IAM data; the source archive is not a DB backup. Do not execute historical IAM migrations individually against the current database.

## Required deployment/configuration

Cloud inspection found **no Commerce OAuth resource** (local identifier `http://localhost:5059` or `application=commerce` metadata) and **16 existing merchant profiles plus 16 stores without SSO links**. Their commercial data remains intact. A production end-to-end management flow has not been established.

1. Deploy the updated SSO before Commerce, preserving its existing issuer/signing keys.
2. Through native SSO OAuth administration, register the exact Commerce origin with `adminCreateOAuthResource`/the resource UI, metadata `{ "application": "commerce" }`, lifetime at most 600 seconds and allowed `marketplace:read/write`, `restaurant:read/write` scopes. Bind the two existing application clients through `adminLinkClientResource`/the admin UI; update their scope ceilings if necessary. Do not widen unrelated applications' access.
3. Set `NITRO_PUBLIC_AUTH_URL` to the updated SSO. Commerce resolves its audience and enabled client bindings from the SSO Application Directory. For local testing, register `http://localhost:5059`. For production, register the deployed HTTPS origin.
4. Create/select organizations, teams and memberships using SSO's existing Organization APIs. Verify ownership and branch identity before mapping old Commerce profiles; do not guess IDs or automatically import old authority.
5. Assign the trusted operator's existing confidential OAuth client the exact Commerce audience and machine scope `commerce:identity:link` through native SSO administration. Call `PUT /commerce/merchant/:merchantId/identity` with `{ "ssoOrganizationId": "<SSO UUID>" }`, then `PUT /commerce/merchant/:merchantId/store/:id/identity` with `{ "ssoTeamId": "<SSO UUID>" }`. These routes reject browser/user/cookie access, permit same-mapping replay and refuse reassignment. This is privileged migration authority, never a browser-client scope. No new shared-secret mechanism was added.
6. New commercial profiles use existing merchant/store endpoints with mandatory external SSO IDs. Former IAM routes return 404. Application callers must adopt the SSO APIs in a separate application-scoped change; those apps were not modified here.

The obsolete Marketplace importer that created local IAM is archive-only at `legacy/scripts/import-marketplace.mjs`; it is no longer an executable root import path. Future imports require verified SSO mappings.

## Verification evidence

| Check | Result |
|---|---|
| Commerce unit Vitest | **64 passed**, 7 files |
| Commerce Neon Vitest | **71 passed**: 47 lifecycle, 18 procurement, 6 external identity |
| New SSO bearer/authority/plugin tests | **25 passed**, native JWT/JWKS, role matrix and actual Better Auth handler/session/validation |
| SSO Neon Vitest | **6 passed**, canonical membership, independent team roles, revocation and bans |
| Commerce TypeScript/Nitro build | Passed; optional `pg-native` tracing warning did not fail the build |
| SSO TypeScript | Passed |
| Built Bun HTTP smoke | Health 200, unauthenticated merchant 401, retired organization/member routes 404 |
| Archive SHA-256 | 117/117 match |

Cloud tests create and clean only their UUID fixtures. Commerce uses real business SQL with controlled SSO responses for HTTP scenarios; SSO cloud tests exercise canonical live authorization tables. These do not replace browser/multi-account journeys, deployed SSO integration or payment-provider sandbox testing.

The complete SSO suite was also run: **327 passed / 8 failed**, across 54 files, with failures in three files: six application resource-binding contract cases, one GorCer orbit color case and one storage-credential case expecting 403 but receiving 401. Unrelated app/resource/UI/storage policies were not changed merely to make the suite green. The new Commerce authority suites and SSO TypeScript passed.

Cloud regression caught and fixed two additional defects: an inactive store could not be reactivated by its admin, and generic read authority unintentionally included restricted cost reads. Regression checks passed after both fixes.
