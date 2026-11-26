import { z } from "@gorth-com/structure/cores/zod";
import { sql } from "drizzle-orm";
export const merchantDetailResource = z.enum([
  "store",
  "category",
  "product",
  "variant",
  "warehouse",
  "promotion",
  "tax",
]);
export const merchantDetailSelections = {
  store: sql`id,merchant_id,sso_team_id,business_kind,name,code,address,delivery_fee_minor,active`,
  category: sql`id,merchant_id,name,slug,parent_id,active`,
  product: sql`id,merchant_id,category_id,title,description,kind,media_asset_ids,option_groups,status,version`,
  variant: sql`id,merchant_id,product_id,sku,title,price_minor,stock_managed,attributes,active,version`,
  warehouse: sql`id,merchant_id,store_id,name,active`,
  promotion: sql`id,merchant_id,name,code,kind,amount,min_subtotal_minor,max_discount_minor,starts_at,ends_at,"limit",per_customer_limit,active`,
  tax: sql`id,merchant_id,name,country,basis_points,inclusive,active`,
};
