-- Keep all business IDs and existing order/stock foreign keys. No SSO schema changes.
ALTER TABLE commerce.merchant RENAME TO organization;
ALTER TABLE commerce.org_member RENAME TO member;
ALTER TABLE commerce.member RENAME COLUMN org_id TO organization_id;
ALTER TABLE commerce.store RENAME TO team;
ALTER TABLE commerce.team RENAME COLUMN merchant_id TO organization_id;
ALTER TABLE commerce.store_member RENAME TO team_member;
ALTER TABLE commerce.team_member RENAME COLUMN org_id TO organization_id;
ALTER TABLE commerce.team_member RENAME COLUMN store_id TO team_id;

ALTER TABLE commerce.organization ADD COLUMN slug text;
UPDATE commerce.organization SET slug='org-'||id::text;
ALTER TABLE commerce.organization ALTER COLUMN slug SET NOT NULL;
ALTER TABLE commerce.organization ALTER COLUMN slug SET DEFAULT ('org-'||gen_random_uuid()::text);
ALTER TABLE commerce.organization ADD CONSTRAINT commerce_organization_slug_unique UNIQUE(slug);
ALTER TABLE commerce.organization ADD COLUMN logo text, ADD COLUMN metadata text;

-- Replace composite primary keys with native entity IDs, retaining pair uniqueness.
DO $$ DECLARE r record; BEGIN
  FOR r IN SELECT conname FROM pg_constraint WHERE conrelid='commerce.team_member'::regclass AND confrelid='commerce.member'::regclass LOOP
    EXECUTE format('ALTER TABLE commerce.team_member DROP CONSTRAINT %I',r.conname);
  END LOOP;
  FOR r IN SELECT conname FROM pg_constraint WHERE conrelid='commerce.member'::regclass AND contype='p' LOOP
    EXECUTE format('ALTER TABLE commerce.member DROP CONSTRAINT %I',r.conname);
  END LOOP;
  FOR r IN SELECT conname FROM pg_constraint WHERE conrelid='commerce.team_member'::regclass AND contype='p' LOOP
    EXECUTE format('ALTER TABLE commerce.team_member DROP CONSTRAINT %I',r.conname);
  END LOOP;
END $$;
ALTER TABLE commerce.member ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid(), ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE commerce.member ADD PRIMARY KEY(id), ADD CONSTRAINT commerce_member_org_user_unique UNIQUE(organization_id,user_id);
ALTER TABLE commerce.member ALTER COLUMN role SET DEFAULT 'member';
ALTER TABLE commerce.team ADD COLUMN member_count integer NOT NULL DEFAULT 0, ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(), ADD COLUMN updated_at timestamptz DEFAULT now();
ALTER TABLE commerce.team ALTER COLUMN code SET DEFAULT ('team-'||gen_random_uuid()::text);
ALTER TABLE commerce.team_member ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid(), ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(), ADD COLUMN membership_key text;
ALTER TABLE commerce.team_member ADD PRIMARY KEY(id), ADD CONSTRAINT commerce_team_member_team_user_unique UNIQUE(team_id,user_id), ADD UNIQUE(membership_key);
ALTER TABLE commerce.team_member ADD CONSTRAINT commerce_team_member_org_user_fk FOREIGN KEY(organization_id,user_id) REFERENCES commerce.member(organization_id,user_id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE commerce.team_member DROP CONSTRAINT commerce_store_member_role;
ALTER TABLE commerce.team_member ADD CONSTRAINT commerce_store_member_role CHECK(role IN('member','manager','staff','catalog','inventory','fulfillment','finance','support','viewer'));
ALTER TABLE commerce.team_member ALTER COLUMN role SET DEFAULT 'member';
UPDATE commerce.team_member SET membership_key=translate(rtrim(encode(sha256(convert_to(format('["%s","%s"]',team_id,user_id),'UTF8')),'base64'),'='),'+/','-_');
UPDATE commerce.team t SET member_count=(SELECT count(*)::int FROM commerce.team_member tm WHERE tm.team_id=t.id);

ALTER TABLE commerce."user" ADD COLUMN email_verified boolean NOT NULL DEFAULT false, ADD COLUMN image text, ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(), ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
CREATE TABLE commerce.invitation(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES commerce.organization(id) ON DELETE CASCADE,
  email text NOT NULL,role text NOT NULL DEFAULT 'member' CHECK(role='member'),status text NOT NULL DEFAULT 'pending' CHECK(status IN('pending','accepted','rejected','canceled')),
  team_id text,inviter_id uuid NOT NULL REFERENCES commerce."user"(id),expires_at timestamptz NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX commerce_invitation_org_email_idx ON commerce.invitation(organization_id,email);
CREATE UNIQUE INDEX commerce_invitation_pending_unique ON commerce.invitation(organization_id,lower(email)) WHERE status='pending';
CREATE TABLE commerce.session(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),token text NOT NULL UNIQUE,user_id uuid NOT NULL REFERENCES commerce."user"(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),ip_address text,user_agent text,
  active_organization_id uuid REFERENCES commerce.organization(id) ON DELETE SET NULL,active_team_id uuid REFERENCES commerce.team(id) ON DELETE SET NULL,
  context_key text NOT NULL UNIQUE
);

-- The extra organization_id retains composite tenant isolation while native
-- Better Auth inserts only teamId/userId. It is populated from the owning team.
CREATE FUNCTION commerce.prepare_team_member() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE tenant uuid; BEGIN
  SELECT organization_id INTO tenant FROM commerce.team WHERE id=NEW.team_id;
  IF tenant IS NULL OR (NEW.organization_id IS NOT NULL AND NEW.organization_id<>tenant) THEN
    RAISE EXCEPTION 'team_organization_mismatch' USING ERRCODE='23514';
  END IF;
  NEW.organization_id=tenant;
  NEW.membership_key=translate(rtrim(encode(sha256(convert_to(format('["%s","%s"]',NEW.team_id,NEW.user_id),'UTF8')),'base64'),'='),'+/','-_');
  RETURN NEW;
END $$;
CREATE TRIGGER commerce_prepare_team_member BEFORE INSERT OR UPDATE ON commerce.team_member FOR EACH ROW EXECUTE FUNCTION commerce.prepare_team_member();

-- Deferred because native invitation acceptance inserts the team assignment
-- before the org member inside one database transaction.
CREATE FUNCTION commerce.enforce_team_member_role() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF EXISTS(SELECT 1 FROM commerce.team_member tm JOIN commerce.member m ON m.organization_id=tm.organization_id AND m.user_id=tm.user_id WHERE tm.id=NEW.id AND m.role<>'member') THEN
    RAISE EXCEPTION 'org_admin_requires_no_team_assignment' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER commerce_team_member_role_guard AFTER INSERT OR UPDATE ON commerce.team_member DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION commerce.enforce_team_member_role();
CREATE FUNCTION commerce.clean_member_context() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF TG_OP='DELETE' THEN
    UPDATE commerce.session SET active_organization_id=NULL,active_team_id=NULL WHERE user_id=OLD.user_id AND active_organization_id=OLD.organization_id;
  ELSIF NEW.role IN('owner','admin') THEN
    DELETE FROM commerce.team_member WHERE organization_id=NEW.organization_id AND user_id=NEW.user_id;
  ELSE
    UPDATE commerce.session SET active_team_id=NULL WHERE user_id=NEW.user_id AND active_organization_id=NEW.organization_id AND NOT EXISTS(SELECT 1 FROM commerce.team_member tm WHERE tm.team_id=active_team_id AND tm.user_id=NEW.user_id);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER commerce_clean_member_context AFTER UPDATE OR DELETE ON commerce.member FOR EACH ROW EXECUTE FUNCTION commerce.clean_member_context();
CREATE FUNCTION commerce.clean_team_context() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  UPDATE commerce.session s SET active_team_id=NULL WHERE s.user_id=OLD.user_id AND s.active_team_id=OLD.team_id AND NOT EXISTS(SELECT 1 FROM commerce.member m WHERE m.organization_id=OLD.organization_id AND m.user_id=OLD.user_id AND m.role IN('owner','admin'));
  RETURN NULL;
END $$;
CREATE TRIGGER commerce_clean_team_context AFTER DELETE ON commerce.team_member FOR EACH ROW EXECUTE FUNCTION commerce.clean_team_context();
