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
  await client.query("CREATE SCHEMA IF NOT EXISTS commerce");
  await client.query(
    "CREATE TABLE IF NOT EXISTS commerce._migration(name text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())",
  );
  for (const name of ["20261029-commerce", "20261029-commerce-delivery","20261030-payment-sync","20261030-storefront","20261030-catalog-slug","20261030-order-note","20261030-product-draft","20261030-procurement","20261030-business-scope","20261030-loyalty","20261030-org-store-membership","20261104-better-auth-organization","20261104-organization-adapter"]) {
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
