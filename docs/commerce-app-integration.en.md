# SSO integration and mixed business branches

Updated 2026-11-05. Commerce does not restore private IAM. SSO owns organizations, teams and memberships; Commerce keeps only external identity references on business profiles.

The additive 20261105-store-business-kind.sql migration introduces retail/restaurant classification per branch, backfills existing branches and preserves the merchant value as a compatible default. Storefront filtering applies branch type before LIMIT and constrains direct details/offers. Private workbench data requires current grants; published catalog access retains its active-only contract.

Merchant lists filter organizationId; store/workbench lists filter teamId/storeId. Warehouse, stock, movement, procurement and studio queries apply branch constraints to records and totals. Organization owner/admin retain organization-wide authority. Query manipulation cannot grant a member access outside assigned teams.

Catalog, SKU, suppliers, tax and promotion are organization-shared data. Existing merchant-wide write authorization remains organization-scoped. Team manager/staff grants govern the supported warehouse/order/fulfillment operations. Application selection and local roles never grant authority.

With explicit user approval, remove-unlinked-profile.mjs deleted 692 dependent rows from unlinked merchant/store profiles; no orders were in that set. Transactional fingerprints protected data outside the deletion set. Migrations preserve other schemas and do not recreate auth tables.

The current Restaurant client gorth-restaurant-chain-management is accepted alongside the legacy client ID for caller compatibility. Imports use the installed @gorth-io namespace without dependency or lockfile changes.

Verification: 64 unit tests, 77 cloud tests, TypeScript and Nitro production build pass. Cloud fixtures use isolated UUID ownership and cleanup; controlled authority/provider boundaries are not real sandbox transactions.

See the [Marketplace report](../../online-marketplace-solution/docs/ecosystem-organization-integration.en.md) for operator steps and system-wide evidence. Commerce stores no application storage keys in its metadata.
