import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { databaseUrl, pgPoolMax } from "@/utils/environment";
if (!databaseUrl) throw new Error("DATABASE_URL is required");
export const pool = new Pool({
  connectionString: databaseUrl,
  max: Number(pgPoolMax) || 5,
  connectionTimeoutMillis: 10000,
  idleTimeoutMillis: 10000,
});
pool.on("error", () => console.error("[commerce-database] pool_error"));
export const database = drizzle({ client: pool });
export type Transaction = Parameters<
  Parameters<typeof database.transaction>[0]
>[0];
export type Executor = Pick<Transaction, "execute">;
