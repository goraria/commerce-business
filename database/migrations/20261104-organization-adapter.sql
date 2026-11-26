-- Required by the native Better Auth Drizzle schema contract. These tables stay
-- empty: Commerce's public router does not mount any core authentication API.
CREATE TABLE commerce.account(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),account_id text NOT NULL,provider_id text NOT NULL,user_id uuid NOT NULL REFERENCES commerce."user"(id) ON DELETE CASCADE,
 access_token text,refresh_token text,id_token text,access_token_expires_at timestamptz,refresh_token_expires_at timestamptz,scope text,password text,
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE commerce.verification(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),identifier text NOT NULL,value text NOT NULL,expires_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now()
);
