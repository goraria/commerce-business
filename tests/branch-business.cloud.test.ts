import { beforeAll, afterAll, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { database, pool } from "@/database";
import * as merchant from "@/models/merchant-profile";
import { rawListStudioProductManagement, rawCreateProduct, rawGetProduct, rawListProduct } from "@/models/product"
import * as storefront from "@/services/storefront";
import { listWorkbench } from "@/services/workbench";
import { getMerchantDetail } from "@/services/merchant-detail";
import { createWarehouse, listWarehouse } from "@/services/inventory";
import { storeInput, pageInput } from "@/schemas/commerce";
import { rawRows } from "@/models/index"
import type { Actor } from "@/utils/interface";
const org = crypto.randomUUID(),
  retail = crypto.randomUUID(),
  restaurant = crypto.randomUUID(),
  product = crypto.randomUUID(),
  variant = crypto.randomUUID();
const actor: Actor = {
  id: crypto.randomUUID(),
  subject: crypto.randomUUID(),
  application: "marketplace",
  grants: [
    { organizationId: org, actions: ["*"] },
    { organizationId: org, teamId: retail, actions: ["manage"] },
    { organizationId: org, teamId: restaurant, actions: ["manage"] },
  ],
};
let mid: string, storeA: string, storeB: string;
beforeAll(async () => {
  await database.execute(
    sql`INSERT INTO commerce."user"(id,external_user_id,name,email) VALUES(${actor.id}::uuid,${actor.subject},'Branch type fixture',${actor.id + "@fixture.invalid"})`,
  );
  mid = String(
    (await merchant.rawCreateMerchant(actor, {
      ssoOrganizationId: org,
      name: "Mixed business fixture",
      currency: "VND",
      businessKind: "retail",
    }))!.id,
  );
  storeA = String(
    (await merchant.rawCreateStore(
      actor,
      mid,
      storeInput.parse({
        ssoTeamId: retail,
        name: "Retail fixture",
        code: "retail-" + retail,
        businessKind: "retail",
      }),
    ))!.id,
  );
  storeB = String(
    (await merchant.rawCreateStore(
      actor,
      mid,
      storeInput.parse({
        ssoTeamId: restaurant,
        name: "Dining fixture",
        code: "dining-" + restaurant,
        businessKind: "restaurant",
      }),
    ))!.id,
  );
  await database.execute(
    sql`INSERT INTO commerce.product(id,merchant_id,title,kind,status) VALUES(${product}::uuid,${mid}::uuid,'Published branch fixture','physical','active')`,
  );
  await database.execute(
    sql`INSERT INTO commerce.variant(id,merchant_id,product_id,sku,title,price_minor,stock_managed) VALUES(${variant}::uuid,${mid}::uuid,${product}::uuid,${variant},'Branch fixture SKU',1000,false)`,
  );
});
afterAll(async () => {
  try {
    if (mid)
      await database.execute(
        sql`DELETE FROM commerce.merchant_profile WHERE id=${mid}::uuid AND sso_organization_id=${org}::uuid`,
      );
    await database.execute(
      sql`DELETE FROM commerce."user" WHERE id=${actor.id}::uuid AND external_user_id=${actor.subject}`,
    );
  } finally {
    await pool.end();
  }
});
it("uses one SSO organization for two different branch types without IAM rows", async () => {
  const stores = await merchant.rawListStore(actor, mid, pageInput.parse({}));
  expect(stores).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: storeA, business_kind: "retail" }),
      expect.objectContaining({ id: storeB, business_kind: "restaurant" }),
    ]),
  );
});
it("selects profiles by live SSO context instead of relying on the first profile page", async () => {
  expect(
    (await merchant.rawListMerchant(actor, { organizationId: org })).map(
      (m) => m.id,
    ),
  ).toEqual([mid]);
  expect(
    await merchant.rawListMerchant(actor, { organizationId: crypto.randomUUID() }),
  ).toEqual([]);
  expect(
    (
      await merchant.rawListStore(actor, mid, {
        ...pageInput.parse({}),
        teamId: restaurant,
      })
    ).map((s) => s.id),
  ).toEqual([storeB]);
  const selected = await listWorkbench(actor, mid, "store", {
    ...pageInput.parse({}),
    teamId: restaurant,
  });
  expect(selected.total).toBe(1);
  expect(selected.data.map((s) => s.id)).toEqual([storeB]);
});
it("limits warehouse rows, search and totals to the selected branch", async () => {
  const a = await createWarehouse(actor, mid, {
    storeId: storeA,
    name: "Retail warehouse",
  });
  await createWarehouse(actor, mid, {
    storeId: storeB,
    name: "Dining warehouse",
  });
  expect(
    (
      await listWarehouse(actor, mid, {
        ...pageInput.parse({}),
        storeId: storeA,
      })
    ).map((w) => w.id),
  ).toEqual([a!.id]);
  const selected = await listWorkbench(actor, mid, "warehouse", {
    ...pageInput.parse({}),
    storeId: storeB,
  });
  expect(selected.total).toBe(1);
  expect(selected.data[0]!.name).toBe("Dining warehouse");
  expect(
    await listWarehouse(actor, mid, {
      ...pageInput.parse({ q: "No such warehouse" }),
      storeId: storeB,
    }),
  ).toEqual([]);
});
it("filters public branches and direct detail by branch type rather than merchant type", async () => {
  expect(
    (await storefront.rawListStore("retail", [storeA, storeB])).map((s) => s.id),
  ).toEqual([storeA]);
  expect(
    (await storefront.rawListStore("restaurant", [storeA, storeB])).map(
      (s) => s.id,
    ),
  ).toEqual([storeB]);
  await expect(storefront.rawGetStore(storeA, "restaurant")).rejects.toMatchObject(
    { status: 404 },
  );
  expect(await storefront.rawGetStore(storeB, "restaurant")).toMatchObject({
    id: storeB,
  });
});
it("selects an eligible branch before the lateral LIMIT and constrains product offers", async () => {
  const dining = await storefront.rawListProduct({
    ids: product,
    business: "restaurant",
  });
  expect(dining.data).toHaveLength(1);
  const result = await storefront.rawGetProduct(product, "restaurant");
  expect(result.offers.map((o) => o.storeId)).toEqual([storeB]);
  const retailResult = await storefront.rawGetProduct(product, "retail");
  expect(retailResult.offers.map((o) => o.storeId)).toEqual([storeA]);
});
it("keeps private workbench data isolated while retaining the published catalog contract", async () => {
  const outsider: Actor = {
    ...actor,
    subject: crypto.randomUUID(),
    grants: [],
  };
  await expect(
    rawListStudioProductManagement(outsider, mid, pageInput.parse({})),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    listWorkbench(outsider, mid, "product", pageInput.parse({})),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    getMerchantDetail(outsider, mid, "product", product),
  ).rejects.toMatchObject({ status: 403 });
  const draft = await rawCreateProduct(actor, mid, {
    title: "Private draft",
    description: "",
    kind: "physical",
    categoryId: null,
    mediaAssetIds: [],
    optionGroups: [],
  });
  await expect(
    rawGetProduct(outsider, mid, String(draft!.id)),
  ).rejects.toMatchObject({ status: 404 });
  expect(
    (await rawListProduct(outsider, mid, pageInput.parse({}))).map(
      (p) => p.id,
    ),
  ).toEqual([product]);
  expect(
    await rawRows(sql`SELECT id FROM commerce.product WHERE id=${product}::uuid`),
  ).toHaveLength(1);
});
