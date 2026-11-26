import { sql } from "drizzle-orm";
import { rows } from "@/services/helper";
import type { Actor } from "@/types/auth";
export async function getCurrentUser(actor: Actor) {
  return (
    await rows(
      sql`SELECT id,external_user_id,email,name,status FROM commerce."user" WHERE id=${actor.id}::uuid`,
    )
  )[0];
}
