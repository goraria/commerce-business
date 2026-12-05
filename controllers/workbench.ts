import { uuid, scopedPageInput } from "@/schemas/commerce";
import { merchantDetailResource } from "@/schemas/merchant-detail";
import { listWorkbench as listWorkbenchServices } from "@/services/workbench";
import type { Event } from "@/modules/utils/interface";
export async function actListWorkbench(e: Event) {
  return e.json(
    await listWorkbenchServices(
      e.get("actor")!,
      uuid.parse(e.req.param("merchantId")),
      merchantDetailResource.parse(e.req.param("resource")),
      scopedPageInput.parse(
        Object.fromEntries(new URL(e.req.url).searchParams),
      ),
    ),
  );
}
