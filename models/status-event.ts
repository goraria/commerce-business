import { sql } from "drizzle-orm"
import { type Executor } from "@/database"

export async function rawStatusEvent(
  tx: Executor,
  orderId: string,
  status: string,
  actorId: string | null = null,
) {
  await tx.execute(
    sql`INSERT INTO commerce.status_event(order_id,status,actor_id) VALUES(${orderId}::uuid,${status},${actorId}::uuid)`,
  );
}
