ALTER TABLE commerce.merchant ADD COLUMN IF NOT EXISTS business_kind text NOT NULL DEFAULT 'retail' CHECK(business_kind IN('retail','restaurant'));
