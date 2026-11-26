import type { AppEvent } from "@/types/auth";
import * as customerServices from "@/services/customer";
import { actor, param, page, body } from "@/utils/controller";
import { formatRows, formatPage } from "@/utils/formatter";
import { customerInput, addressInput } from "@/schemas/commerce";
export async function getCustomer(e: AppEvent) {
  const result = await customerServices.getCustomer(actor(e));
  return Response.json({ data: formatRows(result) }, { status: 200 });
}
export async function updateCustomer(e: AppEvent) {
  const result = await customerServices.updateCustomer(
    actor(e),
    customerInput.parse(await body(e)),
  );
  return Response.json({ data: formatRows(result) }, { status: 200 });
}
export async function listAddress(e: AppEvent) {
  const result = await customerServices.listAddress(actor(e));
  return Response.json({ data: formatRows(result) }, { status: 200 });
}
export async function saveAddress(e: AppEvent) {
  const result = await customerServices.saveAddress(
    actor(e),
    null,
    addressInput.parse(await body(e)),
  );
  return Response.json({ data: formatRows(result) }, { status: 201 });
}
export async function editAddress(e: AppEvent) {
  const result = await customerServices.saveAddress(
    actor(e),
    param(e),
    addressInput.parse(await body(e)),
  );
  return Response.json({ data: formatRows(result) }, { status: 200 });
}
export async function deleteAddress(e: AppEvent) {
  const result = await customerServices.deleteAddress(actor(e), param(e));
  return Response.json({ data: formatRows(result) }, { status: 200 });
}
