import type { AppEvent } from "@/types/auth";
import * as catalogServices from "@/services/catalog";
import { actor, param, page, body } from "@/utils/controller";
import { formatRows, formatPage } from "@/utils/formatter";
import {
  categoryInput,
  attributeInput,
  productInput,
  productEditInput,
  variantInput,
  variantEditInput,
} from "@/schemas/commerce";
export async function editCategory(e: AppEvent) {
  return Response.json(
    {
      data: formatRows(
        await catalogServices.editCategory(
          actor(e),
          param(e, "merchantId"),
          param(e),
          categoryInput.parse(await body(e)),
        ),
      ),
    },
    { status: 200 },
  );
}
export async function createCategory(e: AppEvent) {
  const result = await catalogServices.createCategory(
    actor(e),
    param(e, "merchantId"),
    categoryInput.parse(await body(e)),
  );
  return Response.json({ data: formatRows(result) }, { status: 201 });
}
export async function listCategory(e: AppEvent) {
  const result = await catalogServices.listCategory(
    actor(e),
    param(e, "merchantId"),
    page(e),
  );
  return Response.json(formatPage(result, page(e)), { status: 200 });
}
export async function createAttribute(e: AppEvent) {
  const result = await catalogServices.createAttribute(
    actor(e),
    param(e, "merchantId"),
    attributeInput.parse(await body(e)),
  );
  return Response.json({ data: formatRows(result) }, { status: 201 });
}
export async function listAttribute(e: AppEvent) {
  const result = await catalogServices.listAttribute(
    actor(e),
    param(e, "merchantId"),
    page(e),
  );
  return Response.json(formatPage(result, page(e)), { status: 200 });
}
export async function createProduct(e: AppEvent) {
  const result = await catalogServices.createProduct(
    actor(e),
    param(e, "merchantId"),
    productInput.parse(await body(e)),
  );
  return Response.json({ data: formatRows(result) }, { status: 201 });
}
export async function editProduct(e: AppEvent) {
  const result = await catalogServices.editProduct(
    actor(e),
    param(e, "merchantId"),
    param(e),
    productEditInput.parse(await body(e)),
    e.req.headers.get("authorization")?.slice(7)??"",
  );
  return Response.json({ data: formatRows(result) }, { status: 200 });
}
export async function listProduct(e: AppEvent) {
  const result = await catalogServices.listProduct(
    actor(e),
    param(e, "merchantId"),
    page(e),
  );
  return Response.json(formatPage(result, page(e)), { status: 200 });
}
export async function getProduct(e: AppEvent) {
  const result = await catalogServices.getProduct(
    actor(e),
    param(e, "merchantId"),
    param(e),
  );
  return Response.json({ data: formatRows(result) }, { status: 200 });
}
export async function listStudioProduct(e: AppEvent) {
  const result = await catalogServices.listStudioProduct(
    actor(e),
    param(e, "merchantId"),
    page(e),
  );
  return Response.json(formatPage(result, page(e)), { status: 200 });
}
export async function createVariant(e: AppEvent) {
  const result = await catalogServices.createVariant(
    actor(e),
    param(e, "merchantId"),
    variantInput.parse(await body(e)),
  );
  return Response.json({ data: formatRows(result) }, { status: 201 });
}
export async function editVariant(e: AppEvent) {
  const result = await catalogServices.editVariant(
    actor(e),
    param(e, "merchantId"),
    param(e),
    variantEditInput.parse(await body(e)),
  );
  return Response.json({ data: formatRows(result) }, { status: 200 });
}
