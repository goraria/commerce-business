ALTER TABLE commerce."order" ADD COLUMN IF NOT EXISTS note text;
ALTER TABLE commerce."order" ADD COLUMN IF NOT EXISTS cancellation_reason text;
