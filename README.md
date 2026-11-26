# Gorth Commerce

Shared commercial API for Marketplace and Restaurant. Nitro 3/H3, Bun, TypeScript, Drizzle and PostgreSQL; maintained source lives at root.

SSO owns Organization, Team, Member, Invitation, sessions, roles and active context. Commerce does not host a Better Auth server or duplicate these tables. Better Auth's native OAuth verifier remains the bearer verification engine.

Commerce owns Catalog, commercial merchant/store profiles, Customer/address, Cart, Order/return/refund coordination, Inventory/reservations/movements, Fulfillment, Pricing/tax/promotion, Procurement, Loyalty, Studio/Storefront and transactional integration events. Other platform services retain their existing responsibilities.

## Authorization

Every authenticated user request verifies its existing OAuth bearer and obtains a fresh capability snapshot from the configured SSO at `GET /external/organization/authorization`. Commerce binds those capabilities to the actual merchant/store/order/warehouse. No role, organization or team supplied by a browser grants permission. Owner/admin authority is organization-wide; team authority remains branch-scoped.

The commercial tables `merchant_profile.sso_organization_id` and `store_profile.sso_team_id` reference SSO identities. Business IDs and foreign keys remain unchanged. New profile requests require these external IDs; existing unlinked profiles fail closed until an operator supplies a verified mapping.

See the complete [English report](docs/commerce-rebuild.en.md) and [Vietnamese report](docs/commerce-rebuild.vi.md) for the API, migration, tests and deployment requirements.

## Run

Dependencies are already installed; this rebuild does not install packages or change lockfiles.

```sh
bun run database:migrate
bun run test
bun run test:cloud
bun run typecheck
bun run build
bun run dev
```

Configure server values from `.env.example`. Development port is 5059; health is `GET /health`. Deploy the updated SSO and register the exact Commerce resource/client bindings before switching application traffic to the rebuilt service.

## Archive and migration history

`legacy/` contains the complete pre-rebuild maintained source snapshot: 117 files verified against SHA-256 in `legacy/ARCHIVE-MANIFEST.json`. Secrets, dependencies, generated output and lockfiles are excluded. Legacy is excluded from build, TypeScript and active Vitest discovery.

Previously applied SQL migration files remain immutable at root for checksum verification and fresh database installs. The new migration removes their obsolete IAM tables afterward. Those historical SQL files and archived reports do not describe the current runtime. The obsolete Marketplace importer is archive-only because it created local IAM; it must not run against the new schema.
# commerce-business
