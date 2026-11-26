import type { AppEvent } from "@/types/auth";
import { getCurrentUser as getCurrentUserServices } from "@/services/user";
import { actor } from "@/utils/controller";
export async function getCurrentUser(event: AppEvent) {
  return Response.json(
    { data: await getCurrentUserServices(actor(event)) },
    { status: 200 },
  );
}
