import type { ApiContext } from "@/types/auth";
import { getCurrentUser as getCurrentUserServices } from "@/services/user";
import { actor } from "@/utils/controller";
export async function actGetCurrentUser(event: ApiContext) {
  return event.json(
    { data: await getCurrentUserServices(actor(event)) },
    { status: 200 },
  );
}
