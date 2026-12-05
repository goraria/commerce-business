import { beforeAll, afterAll, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { database, pool } from "@/database";
import * as merchant from "@/models/merchant-profile";
import * as inventory from "@/services/inventory";
import { setState } from "@/services/state";
import { rawRows } from "@/database"
import { rawCheckStorePermission } from "@/models/index"
import { storeInput, pageInput } from "@/schemas/commerce";
import type { Actor } from "@/utils/interface";
const org = crypto.randomUUID(),
  teamA = crypto.randomUUID(),
  teamB = crypto.randomUUID();
const admin: Actor = {
  id: crypto.randomUUID(),
  subject: crypto.randomUUID(),
  application: "restaurant",
  grants: [
    { organizationId: org, actions: ["*"] },
    { organizationId: org, teamId: teamA, actions: ["manage"] },
    { organizationId: org, teamId: teamB, actions: ["manage"] },
  ],
};
const member: Actor = {
  id: crypto.randomUUID(),
  subject: crypto.randomUUID(),
  application: "marketplace",
  grants: [
    {
      organizationId: org,
      teamId: teamA,
      actions: ["inventory:write", "inventory:read", "profile:read"],
    },
    {
      organizationId: org,
      teamId: teamB,
      actions: ["profile:read", "order:read", "fulfillment:write"],
    },
  ],
};
let mid: string, a: string, b: string;
beforeAll(async () => {
  for (const actor of [admin, member])
    await database.execute(
      sql`INSERT INTO commerce."user"(id,external_user_id,email,name) VALUES(${actor.id}::uuid,${actor.subject},${actor.id + "@fixture.invalid"},'External authority fixture')`,
    );
  mid = String(
    (await merchant.rawCreateMerchant(admin, {
      ssoOrganizationId: org,
      name: "SSO-bound business fixture",
      currency: "VND",
    }))!.id,
  );
  a = String(
    (await merchant.rawCreateStore(
      admin,
      mid,
      storeInput.parse({
        ssoTeamId: teamA,
        name: "Branch A",
        code: crypto.randomUUID(),
      }),
    ))!.id,
  );
  b = String(
    (await merchant.rawCreateStore(
      admin,
      mid,
      storeInput.parse({
        ssoTeamId: teamB,
        name: "Branch B",
        code: crypto.randomUUID(),
      }),
    ))!.id,
  );
});
afterAll(async () => {
  try {
    if (mid)
      await database.execute(
        sql`DELETE FROM commerce.merchant_profile WHERE id=${mid}::uuid`,
      );
    for (const actor of [admin, member])
      await database.execute(
        sql`DELETE FROM commerce."user" WHERE id=${actor.id}::uuid AND external_user_id=${actor.subject}`,
      );
  } finally {
    await pool.end();
  }
});
it("contains no local IAM tables, but retains the SSO user projection", async () => {
  const r = await rawRows(
    sql`SELECT table_name FROM information_schema.tables WHERE table_schema='commerce' AND table_name IN('organization','team','member','team_member','invitation','session','account','verification')`,
  );
  expect(r).toEqual([]);
  expect(
    await rawRows(sql`SELECT id FROM commerce."user" WHERE id=${admin.id}::uuid`),
  ).toHaveLength(1);
});
it("org-wide authority selects every branch without a local membership", async () => {
  expect(
    await merchant.rawListStore(admin, mid, pageInput.parse({})),
  ).toHaveLength(2);
});
it("one caller's branch roles cannot be used in another branch or globally", async () => {
  expect(
    await inventory.createWarehouse(member, mid, {
      storeId: a,
      name: "Allowed A",
    }),
  ).toHaveProperty("id");
  await expect(
    inventory.createWarehouse(member, mid, { storeId: b, name: "Denied B" }),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    merchant.rawEditMerchant(member, mid, {
      ssoOrganizationId: org,
      name: "Escalation",
      currency: "VND",
    }),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    merchant.rawCreateStore(
      admin,
      mid,
      storeInput.parse({
        ssoTeamId: crypto.randomUUID(),
        name: "Foreign team",
        code: crypto.randomUUID(),
      }),
    ),
  ).rejects.toMatchObject({ status: 403 });
});
it("inactive branch blocks writes but its admin can reactivate it", async () => {
  await setState(admin, mid, "store", a, false);
  await expect(
    inventory.createWarehouse(member, mid, {
      storeId: a,
      name: "Denied inactive",
    }),
  ).rejects.toMatchObject({ status: 403 });
  await setState(admin, mid, "store", a, true);
  expect(
    await inventory.createWarehouse(member, mid, {
      storeId: a,
      name: "Allowed again",
    }),
  ).toHaveProperty("id");
});
it("revoked upstream grants fail on the next request context", async () => {
  const revoked = { ...member, grants: [] };
  await expect(
    database.transaction((tx) =>
      rawCheckStorePermission(revoked, mid, a, ["inventory"], tx),
    ),
  ).rejects.toMatchObject({ status: 403 });
});
it("identity links replay but cannot be reassigned", async () => {
  expect(await merchant.rawLinkMerchantIdentity(mid, org)).toMatchObject({
    sso_organization_id: org,
  });
  expect(await merchant.rawLinkStoreIdentity(mid, a, teamA)).toMatchObject({
    sso_team_id: teamA,
  });
  await expect(
    merchant.rawLinkMerchantIdentity(mid, crypto.randomUUID()),
  ).rejects.toMatchObject({ status: 409 });
  await expect(
    merchant.rawLinkStoreIdentity(mid, a, crypto.randomUUID()),
  ).rejects.toMatchObject({ status: 409 });
});
