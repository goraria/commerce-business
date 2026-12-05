import { type Executor } from "@/database"
import { statusEvents } from "@/database/schema"

export async function rawStatusEvent(
  tx: Executor,
  orderId: string,
  status: string,
  actorId: string | null = null,
) {
  await tx.insert(statusEvents).values({ orderId, status, actorId });
}
