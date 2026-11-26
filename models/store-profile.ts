import { sql } from "drizzle-orm"
import { type Executor } from "@/database"
import { fail } from "@/lib/errors"
import { rawRows } from "@/models/index"

export async function rawRequireActiveStoreProfileByIdAndMerchantId(id: string, merchantId: string, tx: Executor) {
  const [s] = await rawRows(
    sql`SELECT * FROM commerce.store_profile WHERE id=${id}::uuid AND merchant_id=${merchantId}::uuid AND active`,
    tx,
  );
  if (!s) fail(404, "store_not_found");
  return s;
}
