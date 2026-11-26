ALTER TABLE commerce."order" ADD COLUMN IF NOT EXISTS refunded_minor bigint NOT NULL DEFAULT 0 CHECK(refunded_minor>=0 AND refunded_minor<=total_minor);
