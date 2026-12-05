import { and, eq, ilike, sql } from "drizzle-orm"
import { type Executor, database } from "@/database"
import { merchantProfiles as merchants, storeProfiles as stores } from "@/database/schema"
import { fail } from "@/lib/errors"
import { rawDatabaseColumns, rawMerchantCommand, rawMerchantQuery, rawCheckStorePermission, rawScopedMerchantPredicate, rawStorePermissionPredicate } from "@/models/index"
import { assertExternalPermission, permitted } from "@/lib/auth/authorization"
import { type Actor } from "@/utils/interface"
import { businessKinds } from "@/utils/constant"
import { type z } from "@gorth-com/structure/cores/zod"
import { type merchantInput, type storeInput, type scopedPageInput } from "@/schemas/commerce"

export async function rawCreateMerchant(a: Actor, p: z.infer<typeof merchantInput>) {
  assertExternalPermission(a.grants ?? [], p.ssoOrganizationId, undefined, ["manage"]);
  const businessKind = p.businessKind ?? (a.application === "marketplace"
    ? "retail"
    : businessKinds.find((kind) => kind === a.application));
  if (!businessKind) fail(422, "business_kind_required");
  const [merchant] = await database.insert(merchants).values({
    ssoOrganizationId: p.ssoOrganizationId, name: p.name, currency: p.currency,
    businessKind,
  }).returning(rawDatabaseColumns(merchants));
  return merchant;
}

export function rawListMerchant(a: Actor, query: { organizationId?: string; merchantId?: string } = {}) {
  return database.select(rawDatabaseColumns(merchants)).from(merchants).where(and(
    rawScopedMerchantPredicate(a, sql`${merchants.id}`),
    query.organizationId ? eq(merchants.ssoOrganizationId, query.organizationId) : undefined,
    query.merchantId ? eq(merchants.id, query.merchantId) : undefined,
  )).orderBy(merchants.createdAt, merchants.id).limit(100);
}

export async function rawEditMerchant(a: Actor, m: string, p: z.infer<typeof merchantInput>) {
  return rawMerchantCommand(a, m, [], async (tx) => {
    const old = await rawRequireMerchantProfileById(m, tx);
    if (old.currency !== p.currency || old.sso_organization_id !== p.ssoOrganizationId)
      fail(409, "merchant_identity_or_currency_immutable");
    const [merchant] = await tx.update(merchants).set({
      name: p.name, businessKind: p.businessKind ?? old.business_kind,
    }).where(eq(merchants.id, m)).returning(rawDatabaseColumns(merchants));
    return merchant;
  });
}

export async function rawCreateStore(a: Actor, m: string, p: z.infer<typeof storeInput>) {
  return rawMerchantCommand(a, m, [], async (tx) => {
    const profile = await rawRequireMerchantProfileById(m, tx);
    if (!(a.grants ?? []).some((g) =>
      g.organizationId === profile.sso_organization_id && g.teamId === p.ssoTeamId && permitted(g, ["manage"])))
      fail(403, "sso_store_reference_proof_required");
    const [store] = await tx.insert(stores).values({
      merchantId: m, ssoTeamId: p.ssoTeamId, businessKind: p.businessKind ?? profile.business_kind,
      name: p.name, code: p.code, address: p.address, deliveryFeeMinor: p.deliveryFeeMinor,
    }).returning(rawDatabaseColumns(stores));
    return store;
  });
}

export async function rawEditStore(a: Actor, m: string, id: string, p: z.infer<typeof storeInput>) {
  return rawMerchantQuery(a, m, async (tx) => {
    const old = await rawCheckStorePermission(a, m, id, [], tx);
    if (old.sso_team_id !== p.ssoTeamId) fail(409, "store_identity_immutable");
    const [store] = await tx.update(stores).set({
      businessKind: p.businessKind ?? old.business_kind, name: p.name, code: p.code,
      address: p.address, deliveryFeeMinor: p.deliveryFeeMinor, updatedAt: sql`now()`,
    }).where(and(eq(stores.id, id), eq(stores.merchantId, m))).returning(rawDatabaseColumns(stores));
    return store;
  });
}

export function rawListStore(a: Actor, m: string, p: z.infer<typeof scopedPageInput>) {
  return rawMerchantQuery(a, m, async (tx) =>
    tx.select({
      id: stores.id, merchant_id: stores.merchantId, sso_team_id: stores.ssoTeamId, business_kind: stores.businessKind,
      name: stores.name, code: stores.code, address: stores.address,
      delivery_fee_minor: sql<string>`${stores.deliveryFeeMinor}::text`, active: stores.active,
    }).from(stores).where(and(
      eq(stores.merchantId, m), eq(stores.active, true),
      rawStorePermissionPredicate(a, sql`${stores.merchantId}`, sql`${stores.id}`),
      p.teamId ? eq(stores.ssoTeamId, p.teamId) : undefined,
      p.storeId ? eq(stores.id, p.storeId) : undefined, ilike(stores.name, "%" + p.q + "%"),
    )).orderBy(stores.id).limit(p.limit).offset(p.offset),
  );
}

export async function rawLinkMerchantIdentity(id: string, ssoOrganizationId: string) {
  return database.transaction(async (tx) => {
    const merchant = await rawRequireMerchantProfileById(id, tx, false);
    if (merchant.sso_organization_id && merchant.sso_organization_id !== ssoOrganizationId)
      fail(409, "merchant_identity_immutable");
    const [linked] = await tx.update(merchants).set({ ssoOrganizationId }).where(eq(merchants.id, id))
      .returning({ id: merchants.id, sso_organization_id: merchants.ssoOrganizationId });
    return linked;
  });
}

export async function rawLinkStoreIdentity(m: string, id: string, ssoTeamId: string) {
  return database.transaction(async (tx) => {
    const merchant = await rawRequireMerchantProfileById(m, tx, false);
    if (!merchant.sso_organization_id) fail(409, "merchant_identity_not_linked");
    const [old] = await tx.select({ ssoTeamId: stores.ssoTeamId }).from(stores)
      .where(and(eq(stores.id, id), eq(stores.merchantId, m))).for("update");
    if (!old) fail(404, "store_not_found");
    if (old.ssoTeamId && old.ssoTeamId !== ssoTeamId) fail(409, "store_identity_immutable");
    const [linked] = await tx.update(stores).set({ ssoTeamId }).where(eq(stores.id, id))
      .returning({ id: stores.id, merchant_id: stores.merchantId, sso_team_id: stores.ssoTeamId });
    return linked;
  });
}

export async function rawRequireMerchantProfileById(id: string, tx: Executor, active = true) {
  const [merchant] = await tx.select({
    ...rawDatabaseColumns(merchants), id: merchants.id, currency: merchants.currency, status: merchants.status,
    business_kind: merchants.businessKind, sso_organization_id: merchants.ssoOrganizationId,
  }).from(merchants).where(eq(merchants.id, id)).for("update");
  if (!merchant || (active && merchant.status !== "active")) fail(404, "merchant_not_found");
  return merchant;
}
