import { sql } from "drizzle-orm"
import { type Executor, database } from "@/database"
import { fail } from "@/lib/errors"
import { rawRows, rawMerchantCommand, rawMerchantQuery, rawCheckStorePermission, rawScopedMerchantPredicate, rawStorePermissionPredicate } from "@/models/index"
import { assertExternalPermission, permitted } from "@/lib/auth/authorization"
import { type Actor } from "@/utils/interface"
import { type z } from "@gorth-com/structure/cores/zod"
import { type merchantInput, type storeInput, type scopedPageInput } from "@/schemas/commerce"

export async function rawCreateMerchant(
  a: Actor,
  p: z.infer<typeof merchantInput>,
) {
  assertExternalPermission(a.grants ?? [], p.ssoOrganizationId, undefined, [
    "manage",
  ]);
  return database.transaction(
    async (tx) =>
      (
        await rawRows(
          sql`INSERT INTO commerce.merchant_profile(sso_organization_id,name,currency,business_kind) VALUES(${p.ssoOrganizationId}::uuid,${p.name},${p.currency},${p.businessKind ?? (a.application === "restaurant" ? "restaurant" : "retail")}) RETURNING *`,
          tx,
        )
      )[0],
  );
}

export async function rawListMerchant(
  a: Actor,
  query: { organizationId?: string; merchantId?: string } = {},
) {
  return rawRows(
    sql`SELECT m.* FROM commerce.merchant_profile m WHERE ${rawScopedMerchantPredicate(a, sql`m.id`)} ${query.organizationId ? sql`AND m.sso_organization_id=${query.organizationId}::uuid` : sql``} ${query.merchantId ? sql`AND m.id=${query.merchantId}::uuid` : sql``} ORDER BY m.created_at,m.id LIMIT 100`,
  );
}

export async function rawEditMerchant(
  a: Actor,
  m: string,
  p: z.infer<typeof merchantInput>,
) {
  return rawMerchantCommand(a, m, [], async (tx) => {
    const old = await rawRequireMerchantProfileById(m, tx);
    if (
      old.currency !== p.currency ||
      old.sso_organization_id !== p.ssoOrganizationId
    )
      fail(409, "merchant_identity_or_currency_immutable");
    return (
      await rawRows(
        sql`UPDATE commerce.merchant_profile SET name=${p.name},business_kind=${p.businessKind ?? old.business_kind} WHERE id=${m}::uuid RETURNING *`,
        tx,
      )
    )[0];
  });
}

export async function rawCreateStore(
  a: Actor,
  m: string,
  p: z.infer<typeof storeInput>,
) {
  return rawMerchantCommand(a, m, [], async (tx) => {
    const profile = await rawRequireMerchantProfileById(m, tx);
    if (
      !(a.grants ?? []).some(
        (g) =>
          g.organizationId === profile.sso_organization_id &&
          g.teamId === p.ssoTeamId &&
          permitted(g, ["manage"]),
      )
    )
      fail(403, "sso_store_reference_proof_required");
    return (
      await rawRows(
        sql`INSERT INTO commerce.store_profile(merchant_id,sso_team_id,business_kind,name,code,address,delivery_fee_minor) VALUES(${m}::uuid,${p.ssoTeamId}::uuid,${p.businessKind ?? profile.business_kind},${p.name},${p.code},${JSON.stringify(p.address)}::jsonb,${p.deliveryFeeMinor}) RETURNING *`,
        tx,
      )
    )[0];
  });
}

export async function rawEditStore(
  a: Actor,
  m: string,
  id: string,
  p: z.infer<typeof storeInput>,
) {
  return rawMerchantQuery(a, m, async (tx) => {
    const old = await rawCheckStorePermission(a, m, id, [], tx);
    if (old.sso_team_id !== p.ssoTeamId) fail(409, "store_identity_immutable");
    return (
      await rawRows(
        sql`UPDATE commerce.store_profile SET business_kind=${p.businessKind ?? old.business_kind},name=${p.name},code=${p.code},address=${JSON.stringify(p.address)}::jsonb,delivery_fee_minor=${p.deliveryFeeMinor},updated_at=now() WHERE id=${id}::uuid AND merchant_id=${m}::uuid RETURNING *`,
        tx,
      )
    )[0];
  });
}

export async function rawListStore(
  a: Actor,
  m: string,
  p: z.infer<typeof scopedPageInput>,
) {
  return rawMerchantQuery(a, m, (tx) =>
    rawRows(
      sql`SELECT s.id,s.merchant_id,s.sso_team_id,s.business_kind,s.name,s.code,s.address,s.delivery_fee_minor,s.active FROM commerce.store_profile s WHERE s.merchant_id=${m}::uuid AND s.active AND ${rawStorePermissionPredicate(a, sql`s.merchant_id`, sql`s.id`)} ${p.teamId ? sql`AND s.sso_team_id=${p.teamId}::uuid` : sql``} ${p.storeId ? sql`AND s.id=${p.storeId}::uuid` : sql``} AND s.name ILIKE ${"%" + p.q + "%"} ORDER BY s.id LIMIT ${p.limit} OFFSET ${p.offset}`,
      tx,
    ),
  );
}

export async function rawLinkMerchantIdentity(
  id: string,
  ssoOrganizationId: string,
) {
  return database.transaction(async (tx) => {
    const m = await rawRequireMerchantProfileById(id, tx, false);
    if (m.sso_organization_id && m.sso_organization_id !== ssoOrganizationId)
      fail(409, "merchant_identity_immutable");
    return (
      await rawRows(
        sql`UPDATE commerce.merchant_profile SET sso_organization_id=${ssoOrganizationId}::uuid WHERE id=${id}::uuid RETURNING id,sso_organization_id`,
        tx,
      )
    )[0];
  });
}

export async function rawLinkStoreIdentity(
  m: string,
  id: string,
  ssoTeamId: string,
) {
  return database.transaction(async (tx) => {
    const p = await rawRequireMerchantProfileById(m, tx, false);
    if (!p.sso_organization_id) fail(409, "merchant_identity_not_linked");
    const [old] = await rawRows(
      sql`SELECT * FROM commerce.store_profile WHERE id=${id}::uuid AND merchant_id=${m}::uuid FOR UPDATE`,
      tx,
    );
    if (!old) fail(404, "store_not_found");
    if (old.sso_team_id && old.sso_team_id !== ssoTeamId)
      fail(409, "store_identity_immutable");
    return (
      await rawRows(
        sql`UPDATE commerce.store_profile SET sso_team_id=${ssoTeamId}::uuid WHERE id=${id}::uuid RETURNING id,merchant_id,sso_team_id`,
        tx,
      )
    )[0];
  });
}

export async function rawRequireMerchantProfileById(id: string, tx: Executor, active = true) {
  const [m] = await rawRows(
    sql`SELECT * FROM commerce.merchant_profile WHERE id=${id}::uuid FOR UPDATE`,
    tx,
  );
  if (!m || (active && m.status !== "active")) fail(404, "merchant_not_found");
  return m;
}
