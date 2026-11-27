import { sql } from "drizzle-orm";
import { rawRows } from "@/models/index"
import type { Actor } from "@/utils/interface";
export async function getCurrentUser(actor: Actor) {
  return (
    await rawRows(
      sql`SELECT id,external_user_id,email,name,status FROM commerce."user" WHERE id=${actor.id}::uuid`,
    )
  )[0];
}
