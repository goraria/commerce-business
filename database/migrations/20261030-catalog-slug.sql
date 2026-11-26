ALTER TABLE commerce.product ADD COLUMN IF NOT EXISTS slug text;
CREATE UNIQUE INDEX IF NOT EXISTS commerce_product_slug_unique ON commerce.product(slug) WHERE slug IS NOT NULL;
