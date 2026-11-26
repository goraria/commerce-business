-- An SSO organization can run both restaurants and retail stores. Classify
-- branches, without creating a second merchant or duplicating IAM records.
ALTER TABLE commerce.store_profile ADD COLUMN IF NOT EXISTS business_kind text;
UPDATE commerce.store_profile s SET business_kind=m.business_kind FROM commerce.merchant_profile m WHERE s.merchant_id=m.id AND s.business_kind IS NULL;
ALTER TABLE commerce.store_profile ALTER COLUMN business_kind SET DEFAULT 'retail';
ALTER TABLE commerce.store_profile ALTER COLUMN business_kind SET NOT NULL;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='commerce.store_profile'::regclass AND conname='store_business_kind_check') THEN
  ALTER TABLE commerce.store_profile ADD CONSTRAINT store_business_kind_check CHECK(business_kind IN('retail','restaurant'));
 END IF;
END $$;
