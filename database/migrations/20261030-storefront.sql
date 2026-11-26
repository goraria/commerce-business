CREATE TABLE IF NOT EXISTS commerce.import_receipt(source_hash text PRIMARY KEY,summary jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS commerce_storefront_product_idx ON commerce.product(created_at DESC,id) WHERE status='active';
