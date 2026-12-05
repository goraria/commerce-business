import type { Event } from "@/modules/utils/interface";
import { actor } from "@/utils/controller";
import { studioResource,studioQuery } from "@/schemas/studio";
import { listStudioResource as listStudioResourceServices } from "@/services/studio";
export async function actListStudioResource(e: Event) {
  return e.json(
    await listStudioResourceServices(
      actor(e),
      studioResource.parse(e.req.param("resource")),
      studioQuery.parse(Object.fromEntries(new URL(e.req.url).searchParams)),
    ),
  );
}
