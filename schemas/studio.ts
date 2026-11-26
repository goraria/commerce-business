import { z } from "@gorth-com/structure/cores/zod";
import { sql, type SQL } from "drizzle-orm";
import { pageInput } from "@/schemas/commerce";
export const studioQuery = pageInput.extend({
  merchantId: z.uuid().optional(),
  storeId: z.uuid().optional(),
});
export const studioResource = z.enum([
  "seller",
  "store",
  "category",
  "attribute",
  "product",
  "variant",
  "warehouse",
  "inventory",
  "order",
  "customer",
  "fulfillment",
  "return",
]);
interface Definition {
  from: SQL;
  merchant: SQL;
  store?: SQL;
  id: SQL;
  name: SQL;
  slug?: SQL;
  status?: SQL;
  detail?: SQL;
  count?: SQL;
  price?: SQL;
  created?: SQL;
  capabilities: string[];
}
const catalog = ["catalog", "read"],
  inventory = ["inventory", "read"],
  orders = ["fulfillment", "finance", "support", "read"];
export const studioDefinitions: Record<
  z.infer<typeof studioResource>,
  Definition
> = {
  seller: {
    from: sql`commerce.merchant_profile x`,
    merchant: sql`x.id`,
    id: sql`x.id::text`,
    name: sql`x.name`,
    status: sql`x.status`,
    count: sql`(SELECT count(*)::int FROM commerce.store_profile s WHERE s.merchant_id=x.id)`,
    created: sql`x.created_at`,
    capabilities: [
      "catalog",
      "inventory",
      "fulfillment",
      "finance",
      "support",
      "read",
    ],
  },
  store: {
    from: sql`commerce.store_profile x`,
    merchant: sql`x.merchant_id`,
    store: sql`x.id`,
    id: sql`x.id::text`,
    name: sql`x.name`,
    slug: sql`x.code`,
    count: sql`(SELECT count(*)::int FROM commerce.product p WHERE p.merchant_id=x.merchant_id)`,
    status: sql`CASE WHEN x.active THEN 'active' ELSE 'inactive' END`,
    capabilities: catalog,
  },
  category: {
    from: sql`commerce.category x`,
    merchant: sql`x.merchant_id`,
    id: sql`x.id::text`,
    name: sql`x.name`,
    slug: sql`x.slug`,
    count: sql`(SELECT count(*)::int FROM commerce.product p WHERE p.category_id=x.id)`,
    status: sql`CASE WHEN x.active THEN 'active' ELSE 'inactive' END`,
    capabilities: catalog,
  },
  attribute: {
    from: sql`commerce.attribute x`,
    merchant: sql`x.merchant_id`,
    id: sql`x.id::text`,
    name: sql`x.name`,
    slug: sql`x.code`,
    detail: sql`x.kind`,
    count: sql`jsonb_array_length(x.choices)`,
    capabilities: catalog,
  },
  product: {
    from: sql`commerce.product x`,
    merchant: sql`x.merchant_id`,
    id: sql`x.id::text`,
    name: sql`x.title`,
    slug: sql`coalesce(x.slug,x.id::text)`,
    status: sql`x.status`,
    count: sql`(SELECT count(*)::int FROM commerce.variant v WHERE v.product_id=x.id)`,
    price: sql`(SELECT min(v.price_minor) FROM commerce.variant v WHERE v.product_id=x.id)`,
    detail: sql`coalesce((SELECT string_agg(s.name,', ' ORDER BY s.name) FROM commerce.store_profile s WHERE s.merchant_id=m.id AND s.active),m.name)`,
    created: sql`x.created_at`,
    capabilities: catalog,
  },
  variant: {
    from: sql`commerce.variant x`,
    merchant: sql`x.merchant_id`,
    id: sql`x.id::text`,
    name: sql`x.title`,
    slug: sql`x.sku`,
    status: sql`CASE WHEN x.active THEN 'active' ELSE 'inactive' END`,
    price: sql`x.price_minor`,
    count: sql`coalesce((SELECT sum(b.on_hand-b.reserved) FROM commerce.balance b WHERE b.variant_id=x.id),0)`,
    capabilities: catalog,
  },
  warehouse: {
    from: sql`commerce.warehouse x`,
    merchant: sql`x.merchant_id`,
    store: sql`x.store_id`,
    id: sql`x.id::text`,
    name: sql`x.name`,
    status: sql`CASE WHEN x.active THEN 'active' ELSE 'inactive' END`,
    count: sql`(SELECT count(*)::int FROM commerce.balance b WHERE b.warehouse_id=x.id)`,
    capabilities: inventory,
  },
  inventory: {
    from: sql`commerce.balance x JOIN commerce.warehouse w ON w.id=x.warehouse_id JOIN commerce.variant v ON v.id=x.variant_id`,
    merchant: sql`w.merchant_id`,
    store: sql`w.store_id`,
    id: sql`x.warehouse_id::text||':'||x.variant_id::text`,
    name: sql`v.sku`,
    count: sql`x.on_hand-x.reserved`,
    capabilities: inventory,
  },
  order: {
    from: sql`commerce."order" x`,
    merchant: sql`x.merchant_id`,
    store: sql`x.store_id`,
    id: sql`x.id::text`,
    name: sql`x.id::text`,
    status: sql`x.status`,
    price: sql`x.total_minor`,
    count: sql`(SELECT coalesce(sum(i.quantity),0)::int FROM commerce.order_item i WHERE i.order_id=x.id)`,
    created: sql`x.created_at`,
    capabilities: orders,
  },
  customer: {
    from: sql`commerce.customer x JOIN commerce."user" u ON u.id=x.user_id JOIN (SELECT DISTINCT customer_id,merchant_id FROM commerce."order") rel ON rel.customer_id=x.id`,
    merchant: sql`rel.merchant_id`,
    id: sql`x.id::text||':'||rel.merchant_id::text`,
    name: sql`u.name`,
    count: sql`(SELECT count(*)::int FROM commerce."order" o WHERE o.customer_id=x.id AND o.merchant_id=rel.merchant_id)`,
    capabilities: orders,
  },
  fulfillment: {
    from: sql`commerce.fulfillment x JOIN commerce."order" o ON o.id=x.order_id`,
    merchant: sql`o.merchant_id`,
    store: sql`o.store_id`,
    id: sql`x.id::text`,
    name: sql`coalesce(x.tracking_code,x.id::text)`,
    status: sql`x.status`,
    count: sql`(SELECT coalesce(sum(i.quantity),0)::int FROM commerce.fulfillment_item i WHERE i.fulfillment_id=x.id)`,
    created: sql`x.created_at`,
    capabilities: orders,
  },
  return: {
    from: sql`commerce.return_request x JOIN commerce."order" o ON o.id=x.order_id`,
    merchant: sql`o.merchant_id`,
    store: sql`o.store_id`,
    id: sql`x.id::text`,
    name: sql`x.id::text`,
    status: sql`x.status`,
    detail: sql`x.reason`,
    price: sql`x.refund_amount_minor`,
    count: sql`x.quantity`,
    created: sql`x.created_at`,
    capabilities: ["finance", "support", "read"],
  },
};
export interface StudioRow {
  id: string;
  name: string;
  slug: string;
  status: string;
  detail: string | null;
  itemCount: number;
  price: number | null;
  currency: string;
  createdAt: string | null;
}
