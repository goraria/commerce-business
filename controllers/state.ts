import type { Event } from "@/modules/utils/interface";
import { setState as setStateServices } from "@/services/state";
import { actor, param, body } from "@/utils/controller";
import { stateInput, stateResourceInput } from "@/schemas/commerce";
import { formatRows } from "@/utils/formatter";
export async function actSetState(e: Event) {
  return e.json(
    {
      data: formatRows(
        await setStateServices(
          actor(e),
          param(e, "merchantId"),
          stateResourceInput.parse(e.req.param("resource")),
          param(e),
          stateInput.parse(await body(e)).active,
        ),
      ),
    },
    { status: 200 },
  );
}
