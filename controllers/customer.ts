import type { Event } from "@/modules/utils/interface";
import * as customerServices from "@/models/customer";
import { actor, param, page, body } from "@/utils/controller";
import { formatRows, formatPage } from "@/utils/formatter";
import { customerInput, addressInput } from "@/schemas/commerce";
export async function actGetCustomer(e: Event) {
  const result = await customerServices.rawGetCustomer(actor(e));
  return e.json({ data: formatRows(result) }, { status: 200 });
}
export async function actUpdateCustomer(e: Event) {
  const result = await customerServices.rawUpdateCustomer(
    actor(e),
    customerInput.parse(await body(e)),
  );
  return e.json({ data: formatRows(result) }, { status: 200 });
}
export async function actListAddress(e: Event) {
  const result = await customerServices.rawListAddress(actor(e));
  return e.json({ data: formatRows(result) }, { status: 200 });
}
export async function actSaveAddress(e: Event) {
  const result = await customerServices.rawSaveAddress(
    actor(e),
    null,
    addressInput.parse(await body(e)),
  );
  return e.json({ data: formatRows(result) }, { status: 201 });
}
export async function actEditAddress(e: Event) {
  const result = await customerServices.rawSaveAddress(
    actor(e),
    param(e),
    addressInput.parse(await body(e)),
  );
  return e.json({ data: formatRows(result) }, { status: 200 });
}
export async function actDeleteAddress(e: Event) {
  const result = await customerServices.rawDeleteAddress(actor(e), param(e));
  return e.json({ data: formatRows(result) }, { status: 200 });
}
