CREATE TABLE "commerce"."address" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"customer_id" uuid NOT NULL,
	"recipient" text NOT NULL,
	"phone" text NOT NULL,
	"line1" text NOT NULL,
	"city" text NOT NULL,
	"country" text NOT NULL,
	"postal_code" text,
	"is_default" boolean DEFAULT false NOT NULL
);

CREATE TABLE "commerce"."attribute" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"merchant_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"choices" jsonb DEFAULT '[]' NOT NULL,
	CONSTRAINT "attribute_merchant_id_code_unique" UNIQUE("merchant_id","code")
);

CREATE TABLE "commerce"."balance" (
	"warehouse_id" uuid,
	"variant_id" uuid,
	"on_hand" integer DEFAULT 0 NOT NULL,
	"reserved" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "balance_pkey" PRIMARY KEY("warehouse_id","variant_id"),
	CONSTRAINT "balance_valid" CHECK ("on_hand" >= "reserved" AND "reserved" >= 0)
);

CREATE TABLE "commerce"."cart_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"cart_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"choices" jsonb DEFAULT '{}' NOT NULL
);

CREATE TABLE "commerce"."cart" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"merchant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "commerce"."category" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"merchant_id" uuid NOT NULL,
	"parent_id" uuid,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "category_merchant_id_slug_unique" UNIQUE("merchant_id","slug")
);

CREATE TABLE "commerce"."customer" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"user_id" uuid NOT NULL UNIQUE,
	"phone" text,
	"preferences" jsonb DEFAULT '{}' NOT NULL
);

CREATE TABLE "commerce"."fulfillment_item" (
	"fulfillment_id" uuid,
	"item_id" uuid,
	"quantity" integer NOT NULL,
	CONSTRAINT "fulfillment_item_pkey" PRIMARY KEY("fulfillment_id","item_id")
);

CREATE TABLE "commerce"."fulfillment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"order_id" uuid NOT NULL,
	"status" text DEFAULT 'packing' NOT NULL,
	"carrier" text,
	"tracking_code" text,
	"version" integer DEFAULT 1 NOT NULL,
	"events" jsonb DEFAULT '[]' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "commerce"."member" (
	"merchant_id" uuid,
	"user_id" uuid,
	"role" text NOT NULL,
	CONSTRAINT "member_pkey" PRIMARY KEY("merchant_id","user_id")
);

CREATE TABLE "commerce"."merchant" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"owner_user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"currency" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "commerce"."movement" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"merchant_id" uuid NOT NULL,
	"warehouse_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"reason" text NOT NULL,
	"command_key" text NOT NULL,
	"fingerprint" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "movement_merchant_id_command_key_unique" UNIQUE("merchant_id","command_key")
);

CREATE TABLE "commerce"."order_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"order_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"sku" text NOT NULL,
	"title" text NOT NULL,
	"quantity" integer NOT NULL,
	"unit_minor" bigint NOT NULL,
	"choices" jsonb NOT NULL,
	"stock_managed" boolean NOT NULL
);

CREATE TABLE "commerce"."order" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"merchant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"cart_id" uuid NOT NULL UNIQUE,
	"currency" text NOT NULL,
	"status" text DEFAULT 'awaiting_payment' NOT NULL,
	"payment_status" text DEFAULT 'unpaid' NOT NULL,
	"subtotal_minor" bigint NOT NULL,
	"discount_minor" bigint NOT NULL,
	"tax_minor" bigint NOT NULL,
	"shipping_minor" bigint NOT NULL,
	"total_minor" bigint NOT NULL,
	"address" jsonb NOT NULL,
	"pricing_snapshot" jsonb NOT NULL,
	"promotion_id" uuid,
	"idempotency_key" text NOT NULL,
	"fingerprint" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_customer_id_merchant_id_idempotency_key_unique" UNIQUE("customer_id","merchant_id","idempotency_key")
);

CREATE TABLE "commerce"."outbox" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"merchant_id" uuid NOT NULL,
	"type" text NOT NULL,
	"resource_id" uuid NOT NULL,
	"payload" jsonb DEFAULT '{}' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "commerce"."payment_reference" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"order_id" uuid NOT NULL,
	"external_id" text NOT NULL UNIQUE,
	"event_id" text NOT NULL UNIQUE,
	"amount_minor" bigint NOT NULL,
	"currency" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "commerce"."product" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"merchant_id" uuid NOT NULL,
	"category_id" uuid,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"media_asset_ids" jsonb DEFAULT '[]' NOT NULL,
	"option_groups" jsonb DEFAULT '[]' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "commerce"."promotion" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"merchant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"code" text,
	"kind" text NOT NULL,
	"amount" bigint NOT NULL,
	"min_subtotal_minor" bigint DEFAULT 0 NOT NULL,
	"max_discount_minor" bigint,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"limit" integer,
	"per_customer_limit" integer DEFAULT 1 NOT NULL,
	"used" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "promotion_merchant_id_code_unique" UNIQUE("merchant_id","code")
);

CREATE TABLE "commerce"."reservation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"order_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"warehouse_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"status" text DEFAULT 'reserved' NOT NULL
);

CREATE TABLE "commerce"."return_request" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"order_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"reason" text NOT NULL,
	"status" text DEFAULT 'requested' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"refund_amount_minor" bigint,
	"refund_reference" text UNIQUE,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "commerce"."status_event" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"order_id" uuid NOT NULL,
	"actor_id" uuid,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "commerce"."store" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"merchant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"code" text NOT NULL,
	"address" jsonb DEFAULT '{}' NOT NULL,
	"delivery_fee_minor" bigint DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "store_merchant_id_code_unique" UNIQUE("merchant_id","code")
);

CREATE TABLE "commerce"."tax" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"merchant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"country" text NOT NULL,
	"basis_points" integer NOT NULL,
	"inclusive" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL
);

CREATE TABLE "commerce"."user" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"external_user_id" text NOT NULL UNIQUE,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "commerce"."variant" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"merchant_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"sku" text NOT NULL,
	"title" text NOT NULL,
	"price_minor" bigint NOT NULL,
	"stock_managed" boolean DEFAULT true NOT NULL,
	"attributes" jsonb DEFAULT '{}' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "variant_merchant_id_sku_unique" UNIQUE("merchant_id","sku"),
	CONSTRAINT "variant_price_nonnegative" CHECK ("price_minor" >= 0)
);

CREATE TABLE "commerce"."warehouse" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"merchant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL
);

ALTER TABLE "commerce"."address" ADD CONSTRAINT "address_customer_id_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "commerce"."customer"("id") ON DELETE CASCADE;
ALTER TABLE "commerce"."attribute" ADD CONSTRAINT "attribute_merchant_id_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "commerce"."merchant"("id") ON DELETE CASCADE;
ALTER TABLE "commerce"."balance" ADD CONSTRAINT "balance_warehouse_id_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "commerce"."warehouse"("id") ON DELETE CASCADE;
ALTER TABLE "commerce"."balance" ADD CONSTRAINT "balance_variant_id_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "commerce"."variant"("id") ON DELETE CASCADE;
ALTER TABLE "commerce"."cart_item" ADD CONSTRAINT "cart_item_cart_id_cart_id_fkey" FOREIGN KEY ("cart_id") REFERENCES "commerce"."cart"("id") ON DELETE CASCADE;
ALTER TABLE "commerce"."cart_item" ADD CONSTRAINT "cart_item_variant_id_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "commerce"."variant"("id");
ALTER TABLE "commerce"."cart" ADD CONSTRAINT "cart_merchant_id_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "commerce"."merchant"("id") ON DELETE CASCADE;
ALTER TABLE "commerce"."cart" ADD CONSTRAINT "cart_store_id_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "commerce"."store"("id");
ALTER TABLE "commerce"."cart" ADD CONSTRAINT "cart_customer_id_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "commerce"."customer"("id");
ALTER TABLE "commerce"."category" ADD CONSTRAINT "category_merchant_id_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "commerce"."merchant"("id") ON DELETE CASCADE;
ALTER TABLE "commerce"."customer" ADD CONSTRAINT "customer_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "commerce"."user"("id");
ALTER TABLE "commerce"."fulfillment_item" ADD CONSTRAINT "fulfillment_item_fulfillment_id_fulfillment_id_fkey" FOREIGN KEY ("fulfillment_id") REFERENCES "commerce"."fulfillment"("id") ON DELETE CASCADE;
ALTER TABLE "commerce"."fulfillment_item" ADD CONSTRAINT "fulfillment_item_item_id_order_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "commerce"."order_item"("id") ON DELETE CASCADE;
ALTER TABLE "commerce"."fulfillment" ADD CONSTRAINT "fulfillment_order_id_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "commerce"."order"("id") ON DELETE CASCADE;
ALTER TABLE "commerce"."member" ADD CONSTRAINT "member_merchant_id_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "commerce"."merchant"("id") ON DELETE CASCADE;
ALTER TABLE "commerce"."member" ADD CONSTRAINT "member_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "commerce"."user"("id");
ALTER TABLE "commerce"."merchant" ADD CONSTRAINT "merchant_owner_user_id_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "commerce"."user"("id");
ALTER TABLE "commerce"."movement" ADD CONSTRAINT "movement_merchant_id_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "commerce"."merchant"("id") ON DELETE CASCADE;
ALTER TABLE "commerce"."movement" ADD CONSTRAINT "movement_warehouse_id_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "commerce"."warehouse"("id");
ALTER TABLE "commerce"."movement" ADD CONSTRAINT "movement_variant_id_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "commerce"."variant"("id");
ALTER TABLE "commerce"."order_item" ADD CONSTRAINT "order_item_order_id_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "commerce"."order"("id") ON DELETE CASCADE;
ALTER TABLE "commerce"."order_item" ADD CONSTRAINT "order_item_variant_id_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "commerce"."variant"("id");
ALTER TABLE "commerce"."order" ADD CONSTRAINT "order_merchant_id_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "commerce"."merchant"("id") ON DELETE CASCADE;
ALTER TABLE "commerce"."order" ADD CONSTRAINT "order_store_id_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "commerce"."store"("id");
ALTER TABLE "commerce"."order" ADD CONSTRAINT "order_customer_id_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "commerce"."customer"("id");
ALTER TABLE "commerce"."order" ADD CONSTRAINT "order_cart_id_cart_id_fkey" FOREIGN KEY ("cart_id") REFERENCES "commerce"."cart"("id");
ALTER TABLE "commerce"."order" ADD CONSTRAINT "order_promotion_id_promotion_id_fkey" FOREIGN KEY ("promotion_id") REFERENCES "commerce"."promotion"("id");
ALTER TABLE "commerce"."outbox" ADD CONSTRAINT "outbox_merchant_id_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "commerce"."merchant"("id") ON DELETE CASCADE;
ALTER TABLE "commerce"."payment_reference" ADD CONSTRAINT "payment_reference_order_id_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "commerce"."order"("id") ON DELETE CASCADE;
ALTER TABLE "commerce"."product" ADD CONSTRAINT "product_merchant_id_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "commerce"."merchant"("id") ON DELETE CASCADE;
ALTER TABLE "commerce"."promotion" ADD CONSTRAINT "promotion_merchant_id_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "commerce"."merchant"("id") ON DELETE CASCADE;
ALTER TABLE "commerce"."reservation" ADD CONSTRAINT "reservation_order_id_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "commerce"."order"("id") ON DELETE CASCADE;
ALTER TABLE "commerce"."reservation" ADD CONSTRAINT "reservation_item_id_order_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "commerce"."order_item"("id") ON DELETE CASCADE;
ALTER TABLE "commerce"."reservation" ADD CONSTRAINT "reservation_warehouse_id_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "commerce"."warehouse"("id");
ALTER TABLE "commerce"."reservation" ADD CONSTRAINT "reservation_variant_id_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "commerce"."variant"("id");
ALTER TABLE "commerce"."return_request" ADD CONSTRAINT "return_request_order_id_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "commerce"."order"("id") ON DELETE CASCADE;
ALTER TABLE "commerce"."return_request" ADD CONSTRAINT "return_request_item_id_order_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "commerce"."order_item"("id");
ALTER TABLE "commerce"."status_event" ADD CONSTRAINT "status_event_order_id_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "commerce"."order"("id") ON DELETE CASCADE;
ALTER TABLE "commerce"."status_event" ADD CONSTRAINT "status_event_actor_id_user_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "commerce"."user"("id");
ALTER TABLE "commerce"."store" ADD CONSTRAINT "store_merchant_id_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "commerce"."merchant"("id") ON DELETE CASCADE;
ALTER TABLE "commerce"."tax" ADD CONSTRAINT "tax_merchant_id_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "commerce"."merchant"("id") ON DELETE CASCADE;
ALTER TABLE "commerce"."variant" ADD CONSTRAINT "variant_merchant_id_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "commerce"."merchant"("id") ON DELETE CASCADE;
ALTER TABLE "commerce"."variant" ADD CONSTRAINT "variant_product_id_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "commerce"."product"("id") ON DELETE CASCADE;
ALTER TABLE "commerce"."warehouse" ADD CONSTRAINT "warehouse_merchant_id_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "commerce"."merchant"("id") ON DELETE CASCADE;
ALTER TABLE "commerce"."warehouse" ADD CONSTRAINT "warehouse_store_id_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "commerce"."store"("id");
