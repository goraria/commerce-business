import type { Event } from "@/modules/utils/interface";
import { rawEditCategory, rawCreateCategory, rawListCategory } from "@/models/category"
import { rawCreateAttribute, rawListAttribute } from "@/models/attribute"
import { rawCreateProduct, rawEditProduct, rawListProduct, rawGetProduct, rawListStudioProductManagement } from "@/models/product"
import { rawCreateVariant, rawEditVariant } from "@/models/variant"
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
export async function actEditCategory(e: Event) {
  return e.json(
    {
      data: formatRows(
        await rawEditCategory(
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
export async function actCreateCategory(e: Event) {
  const result = await rawCreateCategory(
    actor(e),
    param(e, "merchantId"),
    categoryInput.parse(await body(e)),
  );
  return e.json({ data: formatRows(result) }, { status: 201 });
}
export async function actListCategory(e: Event) {
  const result = await rawListCategory(
    actor(e),
    param(e, "merchantId"),
    page(e),
  );
  return e.json(formatPage(result, page(e)), { status: 200 });
}
export async function actCreateAttribute(e: Event) {
  const result = await rawCreateAttribute(
    actor(e),
    param(e, "merchantId"),
    attributeInput.parse(await body(e)),
  );
  return e.json({ data: formatRows(result) }, { status: 201 });
}
export async function actListAttribute(e: Event) {
  const result = await rawListAttribute(
    actor(e),
    param(e, "merchantId"),
    page(e),
  );
  return e.json(formatPage(result, page(e)), { status: 200 });
}
export async function actCreateProduct(e: Event) {
  const result = await rawCreateProduct(
    actor(e),
    param(e, "merchantId"),
    productInput.parse(await body(e)),
  );
  return e.json({ data: formatRows(result) }, { status: 201 });
}
export async function actEditProduct(e: Event) {
  const result = await rawEditProduct(
    actor(e),
    param(e, "merchantId"),
    param(e),
    productEditInput.parse(await body(e)),
    e.req.raw.headers.get("authorization")?.slice(7)??"",
  );
  return e.json({ data: formatRows(result) }, { status: 200 });
}
export async function actListProduct(e: Event) {
  const result = await rawListProduct(
    actor(e),
    param(e, "merchantId"),
    page(e),
  );
  return e.json(formatPage(result, page(e)), { status: 200 });
}
export async function actGetProduct(e: Event) {
  const result = await rawGetProduct(
    actor(e),
    param(e, "merchantId"),
    param(e),
  );
  return e.json({ data: formatRows(result) }, { status: 200 });
}
export async function actListStudioProduct(e: Event) {
  const result = await rawListStudioProductManagement(
    actor(e),
    param(e, "merchantId"),
    page(e),
  );
  return e.json(formatPage(result, page(e)), { status: 200 });
}
export async function actCreateVariant(e: Event) {
  const result = await rawCreateVariant(
    actor(e),
    param(e, "merchantId"),
    variantInput.parse(await body(e)),
  );
  return e.json({ data: formatRows(result) }, { status: 201 });
}
export async function actEditVariant(e: Event) {
  const result = await rawEditVariant(
    actor(e),
    param(e, "merchantId"),
    param(e),
    variantEditInput.parse(await body(e)),
  );
  return e.json({ data: formatRows(result) }, { status: 200 });
}
