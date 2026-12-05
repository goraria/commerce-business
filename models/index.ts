import { and, eq, exists, getColumns, or, sql, type SQL } from "drizzle-orm"
import { alias, type AnyPgTable, type PgColumn } from "drizzle-orm/pg-core"
import { database, type Executor, type Transaction } from "@/database"
import { customers, merchantProfiles, storeProfiles, warehouses } from "@/database/schema"
import { fail } from "@/lib/errors"
import { type Actor } from "@/utils/interface"
import { createHash } from "node:crypto"
import { permitted, permissionActions, assertExternalPermission } from "@/lib/auth/authorization"
import { rawRequireMerchantProfileById } from "@/models/merchant-profile"

export function rawDatabaseColumns(table: AnyPgTable): Record<string, PgColumn | SQL> {
  return Object.fromEntries(Object.values(getColumns(table)).map((column) => [
    column.name,
    column.getSQLType() === "bigint" ? sql<string | null>`${column}::text` : column,
  ]));
}

export function rawFingerprint(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function grantPredicate(
  actor: Actor,
  merchant: SQL,
  store: SQL | undefined,
  capabilities: readonly string[] | undefined,
  scope: "merchant" | "store" | "any",
) {
  const actions = capabilities ? permissionActions(capabilities, "read") : null;
  const grants = (actor.grants ?? []).filter(
    (g) =>
      (!actions || permitted(g, actions)) &&
      (scope !== "merchant" || !g.teamId),
  );
  if (!grants.length) return sql`false`;
  const profile = alias(merchantProfiles, "permission_merchant");
  const branch = alias(storeProfiles, "permission_store");
  return or(...grants.map((grant) => {
    const organization = database.select({ id: profile.id }).from(profile).where(and(
      eq(profile.id, merchant), eq(profile.ssoOrganizationId, grant.organizationId),
    ));
    const team = grant.teamId ? database.select({ id: branch.id }).from(branch).where(and(
      store ? eq(branch.id, store) : undefined, eq(branch.merchantId, merchant),
      eq(branch.ssoTeamId, grant.teamId), eq(branch.active, true),
    )) : undefined;
    return and(exists(organization), team ? exists(team) : undefined);
  }))!;
}

export function rawMerchantPermissionPredicate(
  a: Actor,
  m: SQL,
  capabilities?: readonly string[],
) {
  return grantPredicate(a, m, undefined, capabilities, "merchant");
}

export function rawStorePermissionPredicate(
  a: Actor,
  m: SQL,
  s: SQL,
  capabilities: readonly string[] = ["profile:read", "read"],
) {
  return grantPredicate(a, m, s, capabilities, "store");
}

export function rawScopedMerchantPredicate(
  a: Actor,
  m: SQL,
  capabilities?: readonly string[],
) {
  return grantPredicate(a, m, undefined, capabilities, "any");
}

export async function rawCheckMerchantRead(a: Actor, id: string, tx: Executor) {
  const m = await rawRequireMerchantProfileById(id, tx);
  if (!m.sso_organization_id) fail(409, "merchant_identity_not_linked");
  const [allowed] = await tx.select({ permitted: sql`1` }).from(sql`(values (1)) as permission_scope(value)`)
    .where(rawScopedMerchantPredicate(a, sql`${id}::uuid`));
  if (!allowed) fail(403, "sso_authorization_required");
  return m;
}

export async function rawCheckMerchantPermission(
  a: Actor,
  id: string,
  capabilities: readonly string[],
  tx: Executor,
) {
  const m = await rawRequireMerchantProfileById(id, tx);
  if (!m.sso_organization_id) fail(409, "merchant_identity_not_linked");
  assertExternalPermission(
    a.grants ?? [],
    m.sso_organization_id,
    undefined,
    permissionActions(capabilities, "write"),
  );
  return m;
}

export async function rawCheckStorePermission(
  a: Actor,
  m: string,
  id: string,
  capabilities: readonly string[],
  tx: Executor,
  active = true,
) {
  const merchant = await rawRequireMerchantProfileById(m, tx);
  const [store] = await tx.select({
    ...rawDatabaseColumns(storeProfiles), active: storeProfiles.active,
    sso_team_id: storeProfiles.ssoTeamId, business_kind: storeProfiles.businessKind,
  }).from(storeProfiles).where(and(eq(storeProfiles.id, id), eq(storeProfiles.merchantId, m)));
  if (!store) fail(404, "store_not_found");
  if (!merchant.sso_organization_id || !store.sso_team_id)
    fail(409, "store_identity_not_linked");
  if (active && !store.active) fail(403, "store_inactive");
  assertExternalPermission(
    a.grants ?? [],
    merchant.sso_organization_id,
    store.sso_team_id,
    permissionActions(capabilities, "write"),
  );
  return store;
}

export async function rawCheckWarehousePermission(
  a: Actor,
  m: string,
  id: string,
  capabilities: readonly string[],
  tx: Executor,
) {
  const [w] = await tx.select({ id: warehouses.id, store_id: warehouses.storeId, active: warehouses.active })
    .from(warehouses).where(and(eq(warehouses.id, id), eq(warehouses.merchantId, m)));
  if (!w) fail(404, "warehouse_not_found");
  await rawCheckStorePermission(a, m, w.store_id, capabilities, tx);
  return w;
}

export async function rawMerchantQuery<T>(
  a: Actor,
  m: string,
  action: (tx: Transaction) => Promise<T>,
) {
  return database.transaction(async (tx) => {
    await rawCheckMerchantRead(a, m, tx);
    return action(tx);
  });
}

export async function rawMerchantCommand<T>(
  a: Actor,
  m: string,
  capabilities: readonly string[],
  action: (tx: Transaction) => Promise<T>,
) {
  return database.transaction(async (tx) => {
    await rawCheckMerchantPermission(a, m, capabilities, tx);
    return action(tx);
  });
}

export async function rawCatalogQuery<T>(
  a: Actor,
  m: string,
  capabilities: readonly string[],
  action: (tx: Transaction) => Promise<T>,
) {
  return rawMerchantQuery(a, m, async (tx) => {
    const [r] = await tx.select({ permitted: sql`1` }).from(sql`(values (1)) as permission_scope(value)`)
      .where(rawScopedMerchantPredicate(a, sql`${m}::uuid`, capabilities));
    if (!r) fail(403, "sso_authorization_required");
    return action(tx);
  });
}

export async function rawCheckOrderRead(
  actor: Actor,
  o: Record<string, any>,
  tx: Executor,
) {
  const [c] = await tx.select({ user_id: customers.userId }).from(customers).where(eq(customers.id, o.customer_id));
  if (c?.user_id !== actor.id)
    await rawCheckStorePermission(
      actor,
      o.merchant_id,
      o.store_id,
      ["read", "catalog", "inventory", "fulfillment", "finance", "support"],
      tx,
    );
}
