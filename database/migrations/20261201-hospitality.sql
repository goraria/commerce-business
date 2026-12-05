ALTER TABLE commerce.merchant_profile
  DROP CONSTRAINT IF EXISTS merchant_business_kind_check,
  DROP CONSTRAINT IF EXISTS merchant_profile_business_kind_check,
  ADD CONSTRAINT merchant_profile_business_kind_check
    CHECK (business_kind IN ('retail', 'restaurant', 'hospitality'));

ALTER TABLE commerce.store_profile
  DROP CONSTRAINT IF EXISTS store_business_kind_check,
  ADD CONSTRAINT store_business_kind_check
    CHECK (business_kind IN ('retail', 'restaurant', 'hospitality'));

ALTER TABLE commerce.outbox_delivery
  DROP CONSTRAINT IF EXISTS outbox_delivery_application_check,
  ADD CONSTRAINT outbox_delivery_application_check
    CHECK (application IN ('marketplace', 'restaurant', 'hospitality'));
