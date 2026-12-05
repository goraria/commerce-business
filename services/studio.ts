import { sql } from "drizzle-orm";
import { rawRows } from "@/database"
import { rawMerchantPermissionPredicate, rawStorePermissionPredicate, rawScopedMerchantPredicate } from "@/models/index"
import {
  studioDefinitions,
  type studioResource,
  type StudioRow,
  type studioQuery,
} from "@/schemas/studio";
import type { z } from "@gorth-com/structure/cores/zod";
import type { Actor } from "@/utils/interface";
import { majorAmount } from "@/utils/storefront";
export async function listStudioResource(
  a: Actor,
  resource: z.infer<typeof studioResource>,
  p: z.infer<typeof studioQuery>,
) {
  const d = studioDefinitions[resource];
  const from = sql`FROM ${d.from} JOIN commerce.merchant_profile m ON m.id=${d.merchant}`;
  const customerScope = sql`EXISTS(SELECT 1 FROM commerce."order" co WHERE co.customer_id=x.id AND co.merchant_id=m.id ${p.storeId ? sql`AND co.store_id=${p.storeId}::uuid` : sql``} AND ${rawStorePermissionPredicate(a, sql`co.merchant_id`, sql`co.store_id`, d.capabilities)})`;
  const scope =
    resource === "customer"
      ? customerScope
      : d.store
        ? rawStorePermissionPredicate(a, sql`m.id`, d.store, d.capabilities)
        : sql`(${rawMerchantPermissionPredicate(a, sql`m.id`, d.capabilities)} OR ${rawScopedMerchantPredicate(a, sql`m.id`, d.capabilities)})`;
  const where = sql`${scope} ${p.storeId && d.store ? sql`AND ${d.store}=${p.storeId}::uuid` : sql``} AND ${d.name} ILIKE ${"%" + p.q + "%"} ${resource === "seller" ? sql`` : sql`AND m.status='active'`} ${p.merchantId ? sql`AND m.id=${p.merchantId}::uuid` : sql``}`;
  const itemCount =
    resource === "customer"
      ? sql`(SELECT count(*)::int FROM commerce."order" co WHERE co.customer_id=x.id AND co.merchant_id=m.id ${p.storeId ? sql`AND co.store_id=${p.storeId}::uuid` : sql``} AND ${rawStorePermissionPredicate(a, sql`co.merchant_id`, sql`co.store_id`, d.capabilities)})`
      : resource === "seller"
        ? sql`(SELECT count(*)::int FROM commerce.store_profile cs WHERE cs.merchant_id=m.id AND ${rawStorePermissionPredicate(a, sql`cs.merchant_id`, sql`cs.id`, d.capabilities)})`
        : resource === "variant"
          ? sql`coalesce((SELECT sum(b.on_hand-b.reserved) FROM commerce.balance b JOIN commerce.warehouse vw ON vw.id=b.warehouse_id WHERE b.variant_id=x.id AND ${rawStorePermissionPredicate(a, sql`vw.merchant_id`, sql`vw.store_id`, ["catalog", "inventory", "read"])}),0)`
          : (d.count ?? sql`0`);
  const detail =
    resource === "product"
      ? sql`coalesce((SELECT string_agg(ds.name,', ' ORDER BY ds.name) FROM commerce.store_profile ds WHERE ds.merchant_id=m.id AND ds.active AND ${rawStorePermissionPredicate(a, sql`ds.merchant_id`, sql`ds.id`, d.capabilities)}),m.name)`
      : (d.detail ?? sql`NULL::text`);
  const data = await rawRows<StudioRow>(
    sql`SELECT ${d.id} AS id,${d.name} AS name,${d.slug ?? d.id} AS slug,${d.status ?? sql`'active'`} AS status,${detail} AS detail,${itemCount} AS "itemCount",${d.price ?? sql`NULL::bigint`} AS price,m.currency,${d.created ?? sql`NULL::timestamptz`} AS "createdAt" ${from} WHERE ${where} ORDER BY ${d.created ?? sql`NULL::timestamptz`} DESC NULLS LAST,${d.id} LIMIT ${p.limit} OFFSET ${p.offset}`,
  );
  const [count] = await rawRows<{ total: number }>(
    sql`SELECT count(*)::int AS total ${from} WHERE ${where}`,
  );
  return {
    data: data.map((r) => ({
      ...r,
      itemCount: Number(r.itemCount),
      price: r.price === null ? null : majorAmount(Number(r.price), r.currency),
    })),
    pagination: {
      total: count!.total,
      limit: p.limit,
      offset: p.offset,
      returned: data.length,
      hasMore: p.offset + data.length < count!.total,
    },
  };
}
