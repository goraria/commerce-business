# Commerce Organization and Team implementation

Updated: 2026-11-04. Scope: `commerce-business` only. Installed runtime: Bun 1.4.4, Better Auth 1.7.16, Nitro 3.0.261103-rc, Drizzle 1.0.0-rc.4, Vitest 5.1.0. No dependency installation, lockfile edits, SSO changes or application changes were made.

## Result and ownership

Commerce now uses the native Better Auth Organization plugin through its public server API for organization creation/list/get/update/full details, team creation/admin updates, invitations created by org administrators, invitation acceptance/rejection/cancellation, organization member lists and active organization/team operations. `lib/auth/organization.ts` hosts the private plugin instance with the native Drizzle adapter.

Commerce remains a resource server authenticated by the existing SSO OAuth bearer verifier. It does not host another sign-in, registration, password or OAuth issuer. The private Better Auth HTTP handler is **not exported or mounted**. Every public Organization route still declares `requireAuth("read")` or `requireAuth("write")` explicitly.

Branch roles, delegated manager invitations, ownership transfer and the existing business authorization rules are Commerce extensions. They are documented below rather than being described as default Better Auth behavior.

## Database model

All tables are in PostgreSQL schema `commerce`. Physical names use the native adapter's snake-case convention; Drizzle fields use camelCase and are passed under native model keys (`organization`, `member`, `team`, `teamMember`, etc.).

| Table                     | Native fields                                                                                           | Commerce extensions                                                                                   |
| ------------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `organization`            | `id`, `name`, `slug`, `logo`, `metadata`, `created_at`                                                  | `owner_user_id`, `currency`, `business_kind`, `status`                                                |
| `member`                  | `id`, `organization_id`, `user_id`, `role`, `created_at`                                                | Unique `(organization_id,user_id)` and restricted org role set                                        |
| `team`                    | `id`, `name`, `organization_id`, `created_at`, `updated_at`, `member_count`                             | Branch `code`, `address`, delivery fee, `active`                                                      |
| `team_member`             | `id`, `team_id`, `user_id`, `created_at`, `membership_key`                                              | `role`; derived `organization_id` for composite tenant integrity                                      |
| `invitation`              | `id`, `organization_id`, `email`, `role`, `status`, `team_id`, `inviter_id`, `expires_at`, `created_at` | Invitations always grant org role `member`; one pending invitation per org/email                      |
| `session`                 | `id`, `token`, `user_id`, expiry/timestamps, IP/user-agent, `active_organization_id`, `active_team_id`  | Hashed `context_key` bound to the verified SSO session/client/user                                    |
| `user`                    | `id`, `name`, `email`, `email_verified`, `image`, timestamps                                            | Existing unique SSO subject, status and sync timestamp                                                |
| `account`, `verification` | Native core adapter fields                                                                              | Required by native adapter validation; these tables are not populated by Commerce authentication APIs |

Memberships now have independent UUID primary keys and timestamps; pair uniqueness is retained. The extra `team_member.organization_id` is not browser-controlled: a database trigger derives it from the team and rejects mismatches. Composite foreign keys require the team and user to belong to the same organization. The membership FK is deferred because native invitation acceptance creates the team assignment before the org member inside one database transaction.

`membership_key` is computed consistently with the installed plugin. Team counters are maintained by the native adapter and synchronized after Commerce membership operations. Role promotion to owner/admin removes redundant team assignments; member removal cascades assignments and clears active selections. Direct assignment of an org administrator to a team is rejected.

`merchant_id` and `store_id` on existing order, cart, warehouse and other business tables remain stable business reference columns. Their foreign keys now reference `organization` and `team`. They are not duplicate membership tables.

## Roles and policy

```text
Organization
├── member: owner / admin / member
└── Team (restaurant branch or store)
    └── team_member: member / manager / staff / functional role
```

| Role                                                 | Effective authority                                                                                                   |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Org owner/admin                                      | All branches in that organization; no team assignment needed; may switch between teams                                |
| Org member without assignment                        | No branch business authority                                                                                          |
| Team member                                          | Can select the assigned active team; no operational write authority until assigned an appropriate role                |
| Team manager                                         | Business operations at the assigned branch; invite ordinary members into that branch and change ordinary branch roles |
| Staff                                                | Order reading and fulfillment at the assigned branch                                                                  |
| Catalog/inventory/fulfillment/finance/support/viewer | Existing function-specific permissions at the assigned branch                                                         |

A manager remains an org `member`. A user can be manager at A and staff at B without another identity record. Managers cannot promote themselves, create org admins, assign another manager, change another manager, invite into another team, or administer a whole org. Org owner/admin may assign managers. Only the owner grants/removes org admins.

Ownership transfer is a transactional Commerce operation: promote an existing active org member, update the business primary owner, demote the previous owner to admin and remove redundant assignments together. The primary/last owner cannot be removed or leave before transfer. Commerce deliberately retains a single primary owner and a single org role per member.

Shared product/category/SKU definitions, pricing/tax/promotion configuration and org-wide settings remain org-admin operations. Team authority does not bypass stock, financial, version or idempotency rules. Full org member/invitation details are restricted to org administrators; managers use scoped team lists instead. Hard organization deletion is disabled in plugin configuration; the existing branch state API remains available.

## Invitation lifecycle

1. An org owner/admin invites an email, optionally to one team, through the native plugin. A branch manager may invite only into their own active team through a guarded Commerce extension.
2. Both org and team roles on acceptance default to `member`. Elevated roles are assigned separately after acceptance.
3. Acceptance/rejection uses the native plugin, requires the verified SSO email to match the recipient, checks expiry/status, and prevents replay. Native acceptance uses real database transactions; concurrent acceptance is tested.
4. Acceptance also rechecks the inviter's current authority and the branch state. A pending invitation from a manager whose authority was revoked cannot grant access.
5. Invitations expire after 48 hours. Pending-invitation limit: 100 per org; org membership and team capacity limits: 1,000. Expired pending invitations for the same org/email are canceled when an authorized caller explicitly re-invites that recipient.

The API returns a recipient-bound invitation ID that an application may place in its acceptance link. This change **does not send email or enable an email provider**. Manager-created invitations produce an existing Commerce outbox event; consumers still own delivery. Do not show an invitation as email-delivered solely because its creation succeeded.

## Active organization/team security

The verified bearer middleware supplies the SSO subject, client/application, session ID and access-token expiry. A request-local `AsyncLocalStorage` context injects that verified actor into the private native API. Headers/body fields never select the actor. The local `user` must still be active and match the SSO subject.

`session.context_key` hashes user/client/session identity. When SSO supplies `sid`, selection survives token refresh within that session. Without `sid`, selection is bound to the current verified access token and may reset after rotation. Different users, applications and SSO sessions have separate selections.

The native session token is random, server-only and never returned as a login credential. Context validity is bounded by the verified access token. Each call reloads and revalidates current memberships/branch state; deleted or revoked selections are cleared. Active IDs are a UI context, not authorization for order/stock operations.

The private plugin host uses a random process-local signing key solely for internal response cookies that are discarded. It never accepts those cookies publicly, so no new persistent auth secret is required. Public authentication remains the configured SSO authority/audience and existing confidential OAuth configuration.

No global session-deletion/invitation-cancellation maintenance job was added: automatic approval review rejected that optional global destructive side effect. Expiry checks and request-time authorization remain enforced without it.

## API contract

Prefix: `/commerce/organization`. Protected routes accept the existing SSO bearer token. Native operation names are retained, while responses keep Commerce's `{data: ...}` envelope. Scoped team member/invitation lists return `{data, pagination}`. The service is not a drop-in cookie-auth endpoint for `organizationClient()`; consuming applications must use their authenticated same-origin backend adapter.

| Method | Suffix                                                           | Main inputs / behavior                                                                                       |
| ------ | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| POST   | `/create`                                                        | `name`, `slug`, optional currency/businessKind/logo/metadata; actor becomes owner                            |
| GET    | `/list`                                                          | Current user's organizations                                                                                 |
| GET    | `/get-organization`                                              | `organizationId`; basic metadata                                                                             |
| GET    | `/get-full-organization`                                         | `organizationId`; org administrators only                                                                    |
| POST   | `/update`                                                        | `organizationId`, `data` containing name/slug/logo/metadata                                                  |
| GET    | `/list-members`                                                  | `organizationId`, bounded `limit`, `offset`, optional `searchValue`; native member IDs and total             |
| GET    | `/get-active-member`                                             | Org role of the active organization                                                                          |
| POST   | `/update-member-role`                                            | `organizationId`, `memberId`, `role: admin                                                                   | member` |
| POST   | `/remove-member`                                                 | `organizationId`, `memberId`                                                                                 |
| POST   | `/leave`                                                         | `organizationId`; owner must transfer first                                                                  |
| POST   | `/transfer-ownership`                                            | `organizationId`, `memberId`; current owner only                                                             |
| POST   | `/set-active`                                                    | `organizationId` or null; clears active team                                                                 |
| GET    | `/active-context`                                                | Only active org/team IDs; no session token                                                                   |
| POST   | `/set-active-team`                                               | `teamId` or null; checks effective access                                                                    |
| POST   | `/create-team`                                                   | `organizationId`, `name`, optional branch code                                                               |
| POST   | `/update-team`                                                   | `organizationId`, `teamId`, `data.name`                                                                      |
| GET    | `/list-teams`                                                    | `organizationId`; only accessible active branches, up to 100; existing branch API supports offset pagination |
| POST   | `/add-team-member`                                               | `teamId`, `userId`; defaults to member, requires existing org membership                                     |
| POST   | `/update-team-member-role`                                       | `teamId`, `userId`, `role`; null revokes assignment                                                          |
| POST   | `/remove-team-member`                                            | `teamId`, `userId`                                                                                           |
| GET    | `/list-team-members`                                             | `teamId`, `q`, `limit`, `offset`; manager/org-admin only                                                     |
| POST   | `/invite-member`                                                 | `organizationId`, `email`, optional `teamId`; role omitted or member                                         |
| GET    | `/list-invitations`                                              | `organizationId`; org-admin only                                                                             |
| GET    | `/list-team-invitations`                                         | `teamId`, `q`, `limit`, `offset`; scoped manager/org-admin                                                   |
| GET    | `/list-user-invitations`                                         | Recipient's own invitation list                                                                              |
| GET    | `/get-invitation`                                                | `invitationId`; native recipient checks                                                                      |
| POST   | `/accept-invitation`, `/reject-invitation`, `/cancel-invitation` | `invitationId`; native checks or scoped manager cancellation                                                 |

Unknown fields are rejected. Browser payloads cannot choose `userId` as the creator, override owner/currency through generic updates, set session context keys, or assign owner/admin as a team role.

Existing `/commerce/merchant/...` and branch business routes remain available and use the normalized tables. No compatibility database views or duplicate old core tables were created. Restaurant/Marketplace UI wiring is outside this change.

## Migration and verification

Main implementation files: `database/schema.ts` and the two new SQL migrations own storage; `lib/auth/organization.ts` owns the private native plugin/SSO actor bridge; `schemas/organization.ts`, `services/organization.ts`, `controllers/organization.ts` and `routes/[...path].ts` own the public contract and domain operations. Existing permission, branch, studio/storefront, stock/order and importer queries were updated to reference the renamed core tables. Public package imports were moved from the obsolete `@gorth/...` namespace to the already installed `@gorth-com/...` packages.

Applied directly to the configured Neon database using `bun run database:migrate`:

- `20261104-better-auth-organization.sql`: preserves business IDs, renames old core tables, adds native fields/IDs/constraints, invitations/session context and integrity triggers.
- `20261104-organization-adapter.sql`: adds the empty core adapter tables required by native schema validation.

The runner uses a transaction, advisory lock, checksums and an outside-Commerce schema comparison. Previously applied migrations were not edited. No reset or import of real application data was performed.

Use the maintained migration runner for deployment. The deferred membership constraint and integrity triggers are part of the native invitation transaction contract; do not replace them with an unreviewed schema reset/push.

Verification commands: `bun run test`, `bun run typecheck`, `bun run build`, `bun run test:cloud`, and migration replay. Cloud tests create UUID-scoped fixtures and remove only their own rows. They cover native adapter behavior, invitations, role isolation, session selection, owner transfer and existing commerce order/payment/stock/procurement paths. These checks do not prove external SSO issuance, email delivery, payment-provider behavior or a completed UI journey in either app.

### Recorded results

| Check                               | Result                                                                                                                                                            |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bun run test`                      | **79/79** tests, 10 files                                                                                                                                         |
| `bun run test:cloud`                | **107/107** tests, 4 files, one complete successful run                                                                                                           |
| `bun run typecheck`                 | Passed                                                                                                                                                            |
| `bun run build`                     | Passed; Nitro production bundle                                                                                                                                   |
| `bun run database:migrate` replay   | Passed; checksums valid, schemas outside Commerce unchanged                                                                                                       |
| Production bundle running under Bun | Health 200; unauthenticated org list/invite 401; unmounted internal sign-up 404; responses `no-store`                                                             |
| Neon inspection after tests         | New core tables present; old merchant/store/org_member/store_member absent; deferred tenant FK verified; zero remaining users from the four test fixture prefixes |
| Core adapter tables                 | Account and verification both empty                                                                                                                               |

Development checks caught and corrected an obsolete branch-update column and an in-request active-context synchronization bug. The final complete cloud run is green. Earlier unsuccessful runs are not counted as passing evidence. The build still reports an optional `pg-native` tracing notice; no dependency was modified to hide it. The temporary Bun smoke-test server was stopped after verification.

Sources: [Better Auth Organization](https://better-auth.com/docs/plugins/organization), [Organization schema](https://better-auth.com/docs/plugins/organization#schema), and the installed Better Auth 1.7.16 implementation/schema, which is the version-specific authority for runtime fields and behavior.
