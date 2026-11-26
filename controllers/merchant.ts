import type { ApiContext } from "@/types/auth";
import * as merchantServices from "@/models/merchant-profile";
import { actor, param, page, body } from "@/utils/controller";
import { formatRows, formatPage } from "@/utils/formatter";
import {merchantIdentityInput,storeIdentityInput} from "@/schemas/authorization";
export async function actLinkMerchantIdentity(e:ApiContext){const p=merchantIdentityInput.parse(await body(e));return e.json({data:formatRows(await merchantServices.rawLinkMerchantIdentity(param(e,"merchantId"),p.ssoOrganizationId))});}
export async function actLinkStoreIdentity(e:ApiContext){const p=storeIdentityInput.parse(await body(e));return e.json({data:formatRows(await merchantServices.rawLinkStoreIdentity(param(e,"merchantId"),param(e),p.ssoTeamId))});}
export async function actEditMerchant(e: ApiContext) {
  return e.json(
    {
      data: formatRows(
        await merchantServices.rawEditMerchant(
          actor(e),
          param(e, "merchantId"),
          merchantInput.parse(await body(e)),
        ),
      ),
    },
    { status: 200 },
  );
}
export async function actEditStore(e: ApiContext) {
  return e.json(
    {
      data: formatRows(
        await merchantServices.rawEditStore(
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
import { merchantInput, storeInput, merchantListInput } from "@/schemas/commerce";
import { scopedPage } from "@/utils/controller";
export async function actCreateMerchant(e: ApiContext) {
  const result = await merchantServices.rawCreateMerchant(
    actor(e),
    merchantInput.parse(await body(e)),
  );
  return e.json({ data: formatRows(result) }, { status: 201 });
}
export async function actListMerchant(e: ApiContext) {
  const result = await merchantServices.rawListMerchant(actor(e),merchantListInput.parse(Object.fromEntries(new URL(e.req.url).searchParams)));
  return e.json({ data: formatRows(result) }, { status: 200 });
}
export async function actCreateStore(e: ApiContext) {
  const result = await merchantServices.rawCreateStore(
    actor(e),
    param(e, "merchantId"),
    storeInput.parse(await body(e)),
  );
  return e.json({ data: formatRows(result) }, { status: 201 });
}
export async function actListStore(e: ApiContext) {
  const result = await merchantServices.rawListStore(
    actor(e),
    param(e, "merchantId"),
    scopedPage(e),
  );
  return e.json(formatPage(result, scopedPage(e)), { status: 200 });
}
