import { type Executor } from "@/database"
import { outbox } from "@/database/schema"

export async function rawEmit(
  tx: Executor,
  merchantId: string,
  type: string,
  resourceId: string,
  payload: unknown = {},
) {
  await tx.insert(outbox).values({ merchantId, type, resourceId, payload });
}
