import { sql } from "drizzle-orm"
import { type Executor } from "@/database"

export async function rawEmit(
  tx: Executor,
  merchantId: string,
  type: string,
  resourceId: string,
  payload: unknown = {},
) {
  await tx.execute(
    sql`INSERT INTO commerce.outbox(merchant_id,type,resource_id,payload) VALUES(${merchantId}::uuid,${type},${resourceId}::uuid,${JSON.stringify(payload)}::jsonb)`,
  );
}
