import { sql, type SQL } from "drizzle-orm"
import { database, type Executor, type Transaction } from "@/database"
import { fail } from "@/lib/errors"
import { type Actor } from "@/utils/interface"
import { createHash } from "node:crypto"
import { permitted, permissionActions, assertExternalPermission } from "@/lib/auth/authorization"
import { rawRequireMerchantProfileById } from "@/models/merchant-profile"

export async function rawRows<T = Record<string, any>>(
  query: SQL,
  tx: Executor = database,
): Promise<T[]> {
  return (await tx.execute(query)).rows as T[];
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
  return sql`(${sql.join(
    grants.map(
      (g) =>
        sql`(EXISTS(SELECT 1 FROM commerce.merchant_profile ap WHERE ap.id=${merchant} AND ap.sso_organization_id=${g.organizationId}::uuid) ${g.teamId ? (store ? sql`AND EXISTS(SELECT 1 FROM commerce.store_profile sp WHERE sp.id=${store} AND sp.merchant_id=${merchant} AND sp.sso_team_id=${g.teamId}::uuid AND sp.active)` : sql`AND EXISTS(SELECT 1 FROM commerce.store_profile sp WHERE sp.merchant_id=${merchant} AND sp.sso_team_id=${g.teamId}::uuid AND sp.active)`) : sql``})`,
    ),
    sql` OR `,
  )} )`;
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
  const [allowed] = await rawRows(
    sql`SELECT 1 WHERE ${rawScopedMerchantPredicate(a, sql`${id}::uuid`)}`,
    tx,
  );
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
  const [store] = await rawRows(
    sql`SELECT * FROM commerce.store_profile WHERE id=${id}::uuid AND merchant_id=${m}::uuid`,
    tx,
  );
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
  const [w] = await rawRows<{ id: string; store_id: string; active: boolean }>(
    sql`SELECT id,store_id,active FROM commerce.warehouse WHERE id=${id}::uuid AND merchant_id=${m}::uuid`,
    tx,
  );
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
    const [r] = await rawRows(
      sql`SELECT 1 WHERE ${rawScopedMerchantPredicate(a, sql`${m}::uuid`, capabilities)}`,
      tx,
    );
    if (!r) fail(403, "sso_authorization_required");
    return action(tx);
  });
}

export async function rawCheckOrderRead(
  actor: Actor,
  o: Record<string, any>,
  tx: Executor,
) {
  const [c] = await rawRows(
    sql`SELECT user_id FROM commerce.customer WHERE id=${o.customer_id}::uuid`,
    tx,
  );
  if (c?.user_id !== actor.id)
    await rawCheckStorePermission(
      actor,
      o.merchant_id,
      o.store_id,
      ["read", "catalog", "inventory", "fulfillment", "finance", "support"],
      tx,
    );
}
