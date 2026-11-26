import { sql } from "drizzle-orm";
import {
  rows,
  orgAccessPredicate,
  storeAccessPredicate,
  assignedOrgAccessPredicate,
} from "@/services/helper";
import {
  studioDefinitions,
  type studioResource,
  type StudioRow,
  type studioQuery,
} from "@/schemas/studio";
import type { z } from "@gorth-com/structure/cores/zod";
import type { Actor } from "@/types/auth";
import { majorAmount } from "@/utils/storefront";
export async function listStudioResource(
  a: Actor,
  resource: z.infer<typeof studioResource>,
  p: z.infer<typeof studioQuery>,
) {
  const d = studioDefinitions[resource];
  const from = sql`FROM ${d.from} JOIN commerce.organization m ON m.id=${d.merchant}`;
  const customerScope = sql`EXISTS(SELECT 1 FROM commerce."order" co WHERE co.customer_id=x.id AND co.merchant_id=m.id AND ${storeAccessPredicate(a, sql`co.merchant_id`, sql`co.store_id`, d.roles)})`;
  const scope =
    resource === "customer"
      ? customerScope
      : d.store
        ? storeAccessPredicate(a, sql`m.id`, d.store, d.roles)
        : sql`(${orgAccessPredicate(a, sql`m.id`)} OR ${assignedOrgAccessPredicate(a, sql`m.id`, d.roles)})`;
  const where = sql`${scope} AND ${d.name} ILIKE ${"%" + p.q + "%"} ${resource === "seller" ? sql`` : sql`AND m.status='active'`} ${p.merchantId ? sql`AND m.id=${p.merchantId}::uuid` : sql``}`;
  const itemCount =
    resource === "customer"
      ? sql`(SELECT count(*)::int FROM commerce."order" co WHERE co.customer_id=x.id AND co.merchant_id=m.id AND ${storeAccessPredicate(a, sql`co.merchant_id`, sql`co.store_id`, d.roles)})`
      : resource === "seller"
        ? sql`(SELECT count(*)::int FROM commerce.team cs WHERE cs.organization_id=m.id AND ${storeAccessPredicate(a, sql`cs.organization_id`, sql`cs.id`, d.roles)})`
        : resource === "variant"
          ? sql`coalesce((SELECT sum(b.on_hand-b.reserved) FROM commerce.balance b JOIN commerce.warehouse vw ON vw.id=b.warehouse_id WHERE b.variant_id=x.id AND ${storeAccessPredicate(a, sql`vw.merchant_id`, sql`vw.store_id`, ["catalog", "inventory", "viewer"])}),0)`
          : (d.count ?? sql`0`);
  const detail =
    resource === "product"
      ? sql`coalesce((SELECT string_agg(ds.name,', ' ORDER BY ds.name) FROM commerce.team ds WHERE ds.organization_id=m.id AND ds.active AND ${storeAccessPredicate(a, sql`ds.organization_id`, sql`ds.id`, d.roles)}),m.name)`
      : (d.detail ?? sql`NULL::text`);
  const data = await rows<StudioRow>(
    sql`SELECT ${d.id} AS id,${d.name} AS name,${d.slug ?? d.id} AS slug,${d.status ?? sql`'active'`} AS status,${detail} AS detail,${itemCount} AS "itemCount",${d.price ?? sql`NULL::bigint`} AS price,m.currency,${d.created ?? sql`NULL::timestamptz`} AS "createdAt" ${from} WHERE ${where} ORDER BY ${d.created ?? sql`NULL::timestamptz`} DESC NULLS LAST,${d.id} LIMIT ${p.limit} OFFSET ${p.offset}`,
  );
  const [count] = await rows<{ total: number }>(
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
