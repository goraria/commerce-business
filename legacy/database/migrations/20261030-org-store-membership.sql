-- Preserve the existing merchant IDs: a merchant is the business organization.
ALTER TABLE commerce.member RENAME TO org_member;
ALTER TABLE commerce.org_member RENAME COLUMN merchant_id TO org_id;
ALTER TABLE commerce.store ADD CONSTRAINT commerce_store_org_id_unique UNIQUE(merchant_id,id);
CREATE TABLE commerce.store_member(
  org_id uuid NOT NULL,
  store_id uuid NOT NULL,
  user_id uuid NOT NULL,
  role text NOT NULL,
  PRIMARY KEY(store_id,user_id),
  FOREIGN KEY(org_id,user_id) REFERENCES commerce.org_member(org_id,user_id) ON DELETE CASCADE,
  FOREIGN KEY(org_id,store_id) REFERENCES commerce.store(merchant_id,id) ON DELETE CASCADE,
  CONSTRAINT commerce_store_member_role CHECK(role IN('manager','staff','catalog','inventory','fulfillment','finance','support','viewer'))
);
CREATE INDEX commerce_store_member_org_user_idx ON commerce.store_member(org_id,user_id);
-- Preserve prior operational grants for EXISTING branches only. New branches are
-- never assigned automatically. Ordinary members without assignments get no access.
INSERT INTO commerce.store_member(org_id,store_id,user_id,role)
SELECT om.org_id,s.id,om.user_id,om.role FROM commerce.org_member om
JOIN commerce.store s ON s.merchant_id=om.org_id
WHERE om.role IN('catalog','inventory','fulfillment','finance','support','viewer');
UPDATE commerce.org_member SET role='member' WHERE role NOT IN('owner','admin');
ALTER TABLE commerce.org_member ADD CONSTRAINT commerce_org_member_role CHECK(role IN('owner','admin','member'));
