-- Explicitly approved IAM removal. Preserve business IDs and all commercial
-- rows/FKs; external SSO IDs are linked separately, never guessed from old IDs.
ALTER TABLE commerce.organization RENAME TO merchant_profile;
ALTER TABLE commerce.team RENAME TO store_profile;
ALTER TABLE commerce.store_profile RENAME COLUMN organization_id TO merchant_id;
ALTER TABLE commerce.merchant_profile ADD COLUMN sso_organization_id uuid UNIQUE;
ALTER TABLE commerce.store_profile ADD COLUMN sso_team_id uuid UNIQUE;
DROP TABLE commerce.session;
DROP TABLE commerce.account;
DROP TABLE commerce.verification;
DROP TABLE commerce.invitation;
DROP TABLE commerce.team_member;
DROP TABLE commerce.member;
DROP FUNCTION IF EXISTS commerce.prepare_team_member();
DROP FUNCTION IF EXISTS commerce.enforce_team_member_role();
DROP FUNCTION IF EXISTS commerce.clean_member_context();
DROP FUNCTION IF EXISTS commerce.clean_team_context();
ALTER TABLE commerce.merchant_profile DROP COLUMN owner_user_id, DROP COLUMN slug, DROP COLUMN logo, DROP COLUMN metadata;
ALTER TABLE commerce.store_profile DROP COLUMN member_count;
