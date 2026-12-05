import type { Event } from "@/modules/utils/interface";
import * as maintenanceServices from "@/services/maintenance";
import { actor, param, page, body } from "@/utils/controller";
import { formatRows, formatPage } from "@/utils/formatter";
import { eventAckInput } from "@/schemas/commerce";
export async function actExpireReservations(e: Event) {
  const result = await maintenanceServices.rawExpireReservations();
  return e.json({ data: formatRows(result) }, { status: 200 });
}
export async function actClaimOutbox(e: Event) {
  const result = await maintenanceServices.rawClaimOutbox(e.get("machine")!);
  return e.json({ data: formatRows(result) }, { status: 200 });
}
export async function actAcknowledgeOutbox(e: Event) {
  const result = await maintenanceServices.rawAcknowledgeOutbox(
    e.get("machine")!,
    param(e),
    eventAckInput.parse(await body(e)).leaseId,
  );
  return e.json({ data: result }, { status: 200 });
}
