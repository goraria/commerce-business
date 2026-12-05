import type { Event } from "@/modules/utils/interface";
import * as merchantServices from "@/models/merchant-profile";
import { actor, param, page, body } from "@/utils/controller";
import { formatRows, formatPage } from "@/utils/formatter";
import {merchantIdentityInput,storeIdentityInput} from "@/schemas/authorization";
export async function actLinkMerchantIdentity(e:Event){const p=merchantIdentityInput.parse(await body(e));return e.json({data:formatRows(await merchantServices.rawLinkMerchantIdentity(param(e,"merchantId"),p.ssoOrganizationId))});}
export async function actLinkStoreIdentity(e:Event){const p=storeIdentityInput.parse(await body(e));return e.json({data:formatRows(await merchantServices.rawLinkStoreIdentity(param(e,"merchantId"),param(e),p.ssoTeamId))});}
export async function actEditMerchant(e: Event) {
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
export async function actEditStore(e: Event) {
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
export async function actCreateMerchant(e: Event) {
  const result = await merchantServices.rawCreateMerchant(
    actor(e),
    merchantInput.parse(await body(e)),
  );
  return e.json({ data: formatRows(result) }, { status: 201 });
}
export async function actListMerchant(e: Event) {
  const result = await merchantServices.rawListMerchant(actor(e),merchantListInput.parse(Object.fromEntries(new URL(e.req.url).searchParams)));
  return e.json({ data: formatRows(result) }, { status: 200 });
}
export async function actCreateStore(e: Event) {
  const result = await merchantServices.rawCreateStore(
    actor(e),
    param(e, "merchantId"),
    storeInput.parse(await body(e)),
  );
  return e.json({ data: formatRows(result) }, { status: 201 });
}
export async function actListStore(e: Event) {
  const result = await merchantServices.rawListStore(
    actor(e),
    param(e, "merchantId"),
    scopedPage(e),
  );
  return e.json(formatPage(result, scopedPage(e)), { status: 200 });
}
