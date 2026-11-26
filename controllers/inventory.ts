import type { ApiContext } from "@/types/auth";
import * as inventoryServices from "@/services/inventory";
import { actor, param, scopedPage, body } from "@/utils/controller";
import { formatRows, formatPage } from "@/utils/formatter";
import { warehouseInput, stockInput } from "@/schemas/commerce";
export async function actCreateWarehouse(e: ApiContext) {
  const result = await inventoryServices.createWarehouse(
    actor(e),
    param(e, "merchantId"),
    warehouseInput.parse(await body(e)),
  );
  return e.json({ data: formatRows(result) }, { status: 201 });
}
export async function actListWarehouse(e: ApiContext) {
  const result = await inventoryServices.listWarehouse(
    actor(e),
    param(e, "merchantId"),
    scopedPage(e),
  );
  return e.json(formatPage(result, scopedPage(e)), { status: 200 });
}
export async function actAdjustStock(e: ApiContext) {
  const result = await inventoryServices.adjustStock(
    actor(e),
    param(e, "merchantId"),
    stockInput.parse(await body(e)),
  );
  return e.json({ data: formatRows(result) }, { status: 200 });
}
export async function actListInventory(e: ApiContext) {
  const result = await inventoryServices.listInventory(
    actor(e),
    param(e, "merchantId"),
    scopedPage(e),
  );
  return e.json(formatPage(result, scopedPage(e)), { status: 200 });
}
export async function actListMovement(e: ApiContext) {
  const result = await inventoryServices.listMovement(
    actor(e),
    param(e, "merchantId"),
    scopedPage(e),
  );
  return e.json(formatPage(result, scopedPage(e)), { status: 200 });
}
