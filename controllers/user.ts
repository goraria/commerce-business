import type { Event } from "@/modules/utils/interface";
import { getCurrentUser as getCurrentUserServices } from "@/services/user";
import { actor } from "@/utils/controller";
export async function actGetCurrentUser(event: Event) {
  return event.json(
    { data: await getCurrentUserServices(actor(event)) },
    { status: 200 },
  );
}
