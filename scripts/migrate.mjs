import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { Pool } from "pg";
import { databaseUrl } from "../utils/environment.ts";
if (!databaseUrl) throw new Error("DATABASE_URL is required");
const pool = new Pool({
  connectionString: databaseUrl,
  max: 1,
  connectionTimeoutMillis: 10000,
});
const client = await pool.connect();
try {
  await client.query("BEGIN");
  await client.query(
    "SELECT pg_advisory_xact_lock(hashtext('gorth-commerce-migration'))",
  );
  const protectedSchema = () =>
    client.query(
      "SELECT table_schema,table_name,column_name,data_type,is_nullable,column_default FROM information_schema.columns WHERE table_schema NOT IN('commerce','pg_catalog','information_schema') ORDER BY table_schema,table_name,ordinal_position",
    );
  const before = await protectedSchema();
  // Compare commercial rows inside the DDL transaction. The only normalized
  // differences are profile table/column renames and removed IAM fields.
  async function businessSnapshot(){
    const result=await client.query("SELECT table_name FROM information_schema.tables WHERE table_schema='commerce' AND table_type='BASE TABLE' AND table_name NOT IN('_migration','member','team_member','invitation','session','account','verification') ORDER BY table_name");
    const snapshot={};
    for(const {table_name:name} of result.rows){
      if(!/^[a-z_]+$/.test(name))throw new Error('unexpected_table');
      let value='to_jsonb(x)',key=name;
      if(['organization','merchant_profile'].includes(name)){key='merchant_profile';value="to_jsonb(x)-ARRAY['owner_user_id','slug','logo','metadata','sso_organization_id']";}
      if(['team','store_profile'].includes(name)){key='store_profile';value="(to_jsonb(x)-ARRAY['member_count','sso_team_id','organization_id','merchant_id','business_kind'])||jsonb_build_object('merchant_id',coalesce(to_jsonb(x)->'merchant_id',to_jsonb(x)->'organization_id'))";}
      const r=await client.query(`SELECT count(*)::int n,md5(coalesce(string_agg(v::text,'' ORDER BY v::text),'')) fingerprint FROM (SELECT ${value} v FROM commerce."${name}" x) records`);
      snapshot[key]=r.rows[0];
    }
    return Object.fromEntries(Object.entries(snapshot).sort(([a],[b])=>a.localeCompare(b)));
  }
  const businessBefore=await businessSnapshot();
  await client.query("CREATE SCHEMA IF NOT EXISTS commerce");
  await client.query(
    "CREATE TABLE IF NOT EXISTS commerce._migration(name text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())",
  );
  for (const name of ["20261029-commerce", "20261029-commerce-delivery","20261030-payment-sync","20261030-storefront","20261030-catalog-slug","20261030-order-note","20261030-product-draft","20261030-procurement","20261030-business-scope","20261030-loyalty","20261030-org-store-membership","20261104-better-auth-organization","20261104-organization-adapter","20261104-external-identity","20261105-store-business-kind","20261106-outbox-delivery","20261201-hospitality"]) {
    const source = await readFile(
        new URL("../database/migrations/" + name + ".sql", import.meta.url),
        "utf8",
      ),
      checksum = createHash("sha256").update(source).digest("hex");
    const old = await client.query(
      "SELECT checksum FROM commerce._migration WHERE name=$1",
      [name],
    );
    if (old.rows.length) {
      if (old.rows[0].checksum !== checksum)
        throw new Error("Migration checksum mismatch");
    } else {
      await client.query(source);
      await client.query(
        "INSERT INTO commerce._migration(name,checksum) VALUES($1,$2)",
        [name, checksum],
      );
    }
  }
  const after = await protectedSchema();
  if (JSON.stringify(before.rows) !== JSON.stringify(after.rows))
    throw new Error("Non-Commerce schema changed");
  const businessAfter=await businessSnapshot();
  if(Object.entries(businessBefore).some(([name,value])=>JSON.stringify(value)!==JSON.stringify(businessAfter[name])))throw new Error("Commercial data changed");
  await client.query("COMMIT");
  console.log(
    "Commerce migration applied; schemas outside commerce preserved.",
  );
} catch (error) {
  await client.query("ROLLBACK");
  console.error("Commerce migration failed", {
    code: /^[A-Z0-9_]+$/.test(error?.code ?? "")
      ? error.code
      : "migration_error",
  });
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
