import type { AppEvent } from "@/types/auth";
import * as maintenanceServices from "@/services/maintenance";
import { actor, param, page, body } from "@/utils/controller";
import { formatRows, formatPage } from "@/utils/formatter";
import { eventAckInput } from "@/schemas/commerce";
export async function expireReservations(e: AppEvent) {
  const result = await maintenanceServices.expireReservations();
  return Response.json({ data: formatRows(result) }, { status: 200 });
}
export async function claimOutbox(e: AppEvent) {
  const result = await maintenanceServices.claimOutbox(e.context.machine!);
  return Response.json({ data: formatRows(result) }, { status: 200 });
}
export async function acknowledgeOutbox(e: AppEvent) {
  const result = await maintenanceServices.acknowledgeOutbox(
    e.context.machine!,
    param(e),
    eventAckInput.parse(await body(e)).leaseId,
  );
  return Response.json({ data: result }, { status: 200 });
}
