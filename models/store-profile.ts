import { and, eq, sql } from "drizzle-orm"
import { type Executor } from "@/database"
import { storeProfiles } from "@/database/schema"
import { fail } from "@/lib/errors"
import { rawDatabaseColumns } from "@/models/index"

export async function rawRequireActiveStoreProfileByIdAndMerchantId(id: string, merchantId: string, tx: Executor) {
  const [s] = await tx.select({ ...rawDatabaseColumns(storeProfiles),
    address: sql<Record<string, unknown>>`${storeProfiles.address}`,
    delivery_fee_minor: sql<string>`${storeProfiles.deliveryFeeMinor}::text`,
  }).from(storeProfiles).where(and(
    eq(storeProfiles.id, id), eq(storeProfiles.merchantId, merchantId), eq(storeProfiles.active, true),
  ));
  if (!s) fail(404, "store_not_found");
  return s;
}
