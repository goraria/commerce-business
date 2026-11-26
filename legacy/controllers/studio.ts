import type { AppEvent } from "@/types/auth";
import { actor } from "@/utils/controller";
import { studioResource,studioQuery } from "@/schemas/studio";
import { listStudioResource as listStudioResourceServices } from "@/services/studio";
export async function listStudioResource(e: AppEvent) {
  return Response.json(
    await listStudioResourceServices(
      actor(e),
      studioResource.parse(e.context.params?.resource),
      studioQuery.parse(Object.fromEntries(new URL(e.req.url).searchParams)),
    ),
  );
}
