import type { AppEvent } from "@/types/auth";
import * as inventoryServices from "@/services/inventory";
import { actor, param, page, body } from "@/utils/controller";
import { formatRows, formatPage } from "@/utils/formatter";
import { warehouseInput, stockInput } from "@/schemas/commerce";
export async function createWarehouse(e: AppEvent) {
  const result = await inventoryServices.createWarehouse(
    actor(e),
    param(e, "merchantId"),
    warehouseInput.parse(await body(e)),
  );
  return Response.json({ data: formatRows(result) }, { status: 201 });
}
export async function listWarehouse(e: AppEvent) {
  const result = await inventoryServices.listWarehouse(
    actor(e),
    param(e, "merchantId"),
    page(e),
  );
  return Response.json(formatPage(result, page(e)), { status: 200 });
}
export async function adjustStock(e: AppEvent) {
  const result = await inventoryServices.adjustStock(
    actor(e),
    param(e, "merchantId"),
    stockInput.parse(await body(e)),
  );
  return Response.json({ data: formatRows(result) }, { status: 200 });
}
export async function listInventory(e: AppEvent) {
  const result = await inventoryServices.listInventory(
    actor(e),
    param(e, "merchantId"),
    page(e),
  );
  return Response.json(formatPage(result, page(e)), { status: 200 });
}
export async function listMovement(e: AppEvent) {
  const result = await inventoryServices.listMovement(
    actor(e),
    param(e, "merchantId"),
    page(e),
  );
  return Response.json(formatPage(result, page(e)), { status: 200 });
}
