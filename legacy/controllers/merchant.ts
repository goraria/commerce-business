import type { AppEvent } from "@/types/auth";
import * as merchantServices from "@/services/merchant";
import { actor, param, page, body } from "@/utils/controller";
import { formatRows, formatPage } from "@/utils/formatter";
export async function editMerchant(e: AppEvent) {
  return Response.json(
    {
      data: formatRows(
        await merchantServices.editMerchant(
          actor(e),
          param(e, "merchantId"),
          merchantInput.parse(await body(e)),
        ),
      ),
    },
    { status: 200 },
  );
}
export async function editStore(e: AppEvent) {
  return Response.json(
    {
      data: formatRows(
        await merchantServices.editStore(
          actor(e),
          param(e, "merchantId"),
          param(e),
          storeInput.parse(await body(e)),
        ),
      ),
    },
    { status: 200 },
  );
}
import { merchantInput, memberInput, storeInput } from "@/schemas/commerce";
export async function createMerchant(e: AppEvent) {
  const result = await merchantServices.createMerchant(
    actor(e),
    merchantInput.parse(await body(e)),
  );
  return Response.json({ data: formatRows(result) }, { status: 201 });
}
export async function listMerchant(e: AppEvent) {
  const result = await merchantServices.listMerchant(actor(e));
  return Response.json({ data: formatRows(result) }, { status: 200 });
}
export async function setMember(e: AppEvent) {
  const result = await merchantServices.setMember(
    actor(e),
    param(e, "merchantId"),
    memberInput.parse(await body(e)),
  );
  return Response.json({ data: formatRows(result) }, { status: 200 });
}
export async function listMember(e: AppEvent) {
  const result = await merchantServices.listMember(
    actor(e),
    param(e, "merchantId"),
  );
  return Response.json({ data: formatRows(result) }, { status: 200 });
}
export async function createStore(e: AppEvent) {
  const result = await merchantServices.createStore(
    actor(e),
    param(e, "merchantId"),
    storeInput.parse(await body(e)),
  );
  return Response.json({ data: formatRows(result) }, { status: 201 });
}
export async function listStore(e: AppEvent) {
  const result = await merchantServices.listStore(
    actor(e),
    param(e, "merchantId"),
    page(e),
  );
  return Response.json(formatPage(result, page(e)), { status: 200 });
}
