ALTER TABLE commerce."order" ADD COLUMN refund_reference text UNIQUE;
CREATE TABLE commerce.event_delivery (
 consumer text NOT NULL,
 event_id uuid NOT NULL REFERENCES commerce.outbox(id) ON DELETE CASCADE,
 lease_id uuid NOT NULL,
 lease_until timestamptz NOT NULL,
 acknowledged_at timestamptz,
 attempts integer NOT NULL DEFAULT 1,
 PRIMARY KEY(consumer,event_id)
);
CREATE INDEX commerce_event_order_idx ON commerce.outbox(created_at,id);
CREATE INDEX commerce_order_due_idx ON commerce."order"(expires_at,id) WHERE status='awaiting_payment';
CREATE INDEX commerce_order_customer_idx ON commerce."order"(customer_id,created_at,id);
CREATE INDEX commerce_order_merchant_idx ON commerce."order"(merchant_id,created_at,id);
CREATE INDEX commerce_product_merchant_idx ON commerce.product(merchant_id,status,created_at,id);
CREATE INDEX commerce_reservation_order_idx ON commerce.reservation(order_id,status);
CREATE INDEX commerce_cart_item_cart_idx ON commerce.cart_item(cart_id);
CREATE INDEX commerce_variant_product_idx ON commerce.variant(product_id);
CREATE UNIQUE INDEX commerce_address_default_idx ON commerce.address(customer_id) WHERE is_default;
