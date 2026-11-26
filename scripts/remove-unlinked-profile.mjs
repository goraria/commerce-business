import { Pool } from "pg"
import { databaseUrl } from "../utils/environment.ts"
if (!databaseUrl) throw Error("DATABASE_URL required")
const pool = new Pool({ connectionString: databaseUrl, max: 1, connectionTimeoutMillis: 10000 })
const quote = value => '"' + value.replaceAll('"', '""') + '"'
const qualified = value => 'commerce.' + quote(value)
const apply = process.argv.includes("--apply")
let client
try {
 client = await pool.connect()
 await client.query("BEGIN")
 await client.query("SELECT pg_advisory_xact_lock(hashtext('commerce:remove-unlinked-profile'))")
 const tables = (await client.query("SELECT table_name FROM information_schema.tables WHERE table_schema='commerce' AND table_type='BASE TABLE' ORDER BY table_name")).rows.map(r => r.table_name)
 // Lock the business schema while determining the complete FK closure. Identity
 // projections, customer accounts and service-owned external rows are not roots.
 for (const table of tables) await client.query("LOCK TABLE " + qualified(table) + " IN SHARE ROW EXCLUSIVE MODE")
 const inconsistent = await client.query("SELECT count(*)::int n FROM commerce.store_profile s JOIN commerce.merchant_profile m ON m.id=s.merchant_id WHERE m.sso_organization_id IS NULL AND s.sso_team_id IS NOT NULL")
 if (inconsistent.rows[0].n) throw Object.assign(Error(), { code: "mixed_identity_tree" })
 await client.query("CREATE TEMP TABLE cleanup_target(table_name text NOT NULL,row_tid tid NOT NULL,PRIMARY KEY(table_name,row_tid)) ON COMMIT DROP")
 await client.query("INSERT INTO cleanup_target SELECT 'merchant_profile',ctid FROM commerce.merchant_profile WHERE sso_organization_id IS NULL")
 await client.query("INSERT INTO cleanup_target SELECT 'store_profile',ctid FROM commerce.store_profile WHERE sso_team_id IS NULL")
 const fks = (await client.query(`SELECT c.relname child,p.relname parent,
 array_agg(ca.attname::text ORDER BY ck.ord) child_cols,array_agg(pa.attname::text ORDER BY ck.ord) parent_cols
 FROM pg_constraint f JOIN pg_class c ON c.oid=f.conrelid JOIN pg_namespace cn ON cn.oid=c.relnamespace
 JOIN pg_class p ON p.oid=f.confrelid JOIN pg_namespace pn ON pn.oid=p.relnamespace
 JOIN LATERAL unnest(f.conkey) WITH ORDINALITY ck(attnum,ord) ON true
 JOIN LATERAL unnest(f.confkey) WITH ORDINALITY pk(attnum,ord) ON pk.ord=ck.ord
 JOIN pg_attribute ca ON ca.attrelid=c.oid AND ca.attnum=ck.attnum
 JOIN pg_attribute pa ON pa.attrelid=p.oid AND pa.attnum=pk.attnum
 WHERE f.contype='f' AND cn.nspname='commerce' AND pn.nspname='commerce'
 GROUP BY f.oid,c.relname,p.relname`)).rows
 for (let pass = 0; ; pass++) {
  let added = 0
  for (const fk of fks) {
   const join = fk.child_cols.map((col,i) => 'c.' + quote(col) + '=p.' + quote(fk.parent_cols[i])).join(' AND ')
   const result = await client.query('INSERT INTO cleanup_target SELECT $1,c.ctid FROM ' + qualified(fk.child) + ' c JOIN ' + qualified(fk.parent) + ' p ON ' + join + ' JOIN cleanup_target t ON t.table_name=$2 AND t.row_tid=p.ctid ON CONFLICT DO NOTHING', [fk.child, fk.parent])
   added += result.rowCount
  }
  if (!added) break
  if (pass > tables.length) throw Object.assign(Error(), { code: "closure_limit" })
 }
 const plan = (await client.query("SELECT table_name,count(*)::int rows FROM cleanup_target GROUP BY table_name ORDER BY table_name")).rows
 if (plan.some(r => ["user", "customer", "address", "_migration"].includes(r.table_name))) throw Object.assign(Error(), { code: "protected_table_in_closure" })
 console.log(JSON.stringify({ apply, target: "Only profiles missing SSO identity and their FK dependents", plan }))
 const names = new Set(plan.map(r => r.table_name)), visiting = new Set(), done = new Set(), order = []
 function visit(name) {
  if (done.has(name)) return
  if (visiting.has(name)) throw Object.assign(Error(), { code: "cyclic_dependency_requires_review" })
  visiting.add(name)
  for (const fk of fks) if (fk.parent === name && fk.child !== name && names.has(fk.child)) visit(fk.child)
  visiting.delete(name); done.add(name); order.push(name)
 }
 for (const name of names) visit(name)
 const snapshots = []
 for (const name of tables) {
  const query = 'SELECT count(*)::int n,md5(coalesce(string_agg(to_jsonb(x)::text,\'\' ORDER BY to_jsonb(x)::text),\'\')) hash FROM ' + qualified(name) + ' x WHERE NOT EXISTS(SELECT 1 FROM cleanup_target t WHERE t.table_name=$1 AND t.row_tid=x.ctid)'
  snapshots.push({ name, query, value: (await client.query(query, [name])).rows[0] })
 }
 if (apply) {
  for (const name of order) await client.query('DELETE FROM ' + qualified(name) + ' x WHERE EXISTS(SELECT 1 FROM cleanup_target t WHERE t.table_name=$1 AND t.row_tid=x.ctid)', [name])
  for (const snapshot of snapshots) {
   const value = (await client.query(snapshot.query, [snapshot.name])).rows[0]
   if (JSON.stringify(value) !== JSON.stringify(snapshot.value)) throw Object.assign(Error(), { code: "untargeted_data_changed" })
  }
  await client.query("COMMIT")
  console.log("Unlinked profile cleanup committed; untargeted data preserved.")
 } else { await client.query("ROLLBACK"); console.log("Dry run only; no rows deleted.") }
} catch (error) {
 if (client) await client.query("ROLLBACK").catch(() => {})
 console.error("Cleanup rolled back", { code: error.code ?? "cleanup_failed" }); process.exitCode = 1
} finally { client?.release(); await pool.end() }
