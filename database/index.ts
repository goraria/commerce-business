import { createDatabasePoolFactory } from "@gorth-com/structure/modules/database";
import { Pool } from "pg";
import { attachDatabasePool } from "@vercel/functions";
import { drizzle } from "drizzle-orm/node-postgres";
import type { SQL } from "drizzle-orm";
import { databaseUrl, pgPoolMax } from "@/utils/environment";
if (!databaseUrl) throw new Error("DATABASE_URL is required");
export const pool = createDatabasePoolFactory((options) => new Pool(options))({
  connectionString: databaseUrl,
  max: Number(pgPoolMax) || 5,
  connectionTimeoutMillis: 10000,
  idleTimeoutMillis: 10000,
});
attachDatabasePool(pool);
pool.on("error", () => console.error("[commerce-database] pool_error"));
export const database = drizzle({ client: pool });
export type Transaction = Parameters<
  Parameters<typeof database.transaction>[0]
>[0];
export type Executor = Pick<Transaction, "execute" | "select" | "insert" | "update">;

/** Driver adapter for legacy service queries and integration fixtures. */
export async function rawRows<T = Record<string, any>>(
  query: SQL,
  tx: Pick<Executor, "execute"> = database,
): Promise<T[]> {
  return (await tx.execute(query)).rows as T[];
}
