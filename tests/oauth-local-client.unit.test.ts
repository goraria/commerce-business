import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import {
  generateKeyPair,
  exportJWK,
  SignJWT,
} from "@gorth-com/structure/cores/jose";
vi.mock("@/lib/auth/platform-application", () => ({
  getPlatformClient: async (id: string) => {
    if (id === "payment-backend") {
      return { application: null, userEnabled: false, machineEnabled: true };
    }
    if (["gorth-online-marketplace-solution", "gorth-online-marketplace-solution-local", "marketplace-production-v2"].includes(id)) {
      return { application: "marketplace", userEnabled: true, machineEnabled: false };
    }
    if (id === "gorth-restaurant-chain-management-system") {
      return { application: "restaurant", userEnabled: true, machineEnabled: false };
    }
    if (id === "new-commerce-app") {
      return { application: "new-storefront", userEnabled: true, machineEnabled: false };
    }
  },
  getPlatformServiceOrigin: async () => "https://commerce.fixture.test",
}));
vi.mock("@/utils/environment", () => ({
  authUrl: "https://sso.fixture.test",
  serviceUrl: "https://commerce.fixture.test",
  nodeEnv: "test",
}));
import { verifyCommerceRequest } from "@/lib/auth/verification";
let keys: Awaited<ReturnType<typeof generateKeyPair>>,
  jwk: Record<string, unknown>;
beforeAll(async () => {
  keys = await generateKeyPair("ES256");
  jwk = {
    ...(await exportJWK(keys.publicKey)),
    kid: "local-commerce",
    alg: "ES256",
  };
});
beforeEach(() =>
  vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json({ keys: [jwk] })),
);
async function request(extra: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000),
    token = await new SignJWT({
      sub: "user",
      sid: "session",
      azp: "gorth-online-marketplace-solution-local",
      scope: "marketplace:write",
      ...extra,
    })
      .setProtectedHeader({
        alg: "ES256",
        typ: "at+jwt",
        kid: "local-commerce",
      })
      .setIssuer("https://sso.fixture.test/auth")
      .setAudience("https://commerce.fixture.test")
      .setIssuedAt(now)
      .setExpirationTime(now + 120)
      .sign(keys.privateKey);
  return new Request("https://commerce.fixture.test/commerce/merchant", {
    headers: { Authorization: "Bearer " + token },
  });
}
it.each([
  "gorth-online-marketplace-solution",
  "gorth-online-marketplace-solution-local",
])("accepts exact Marketplace client %s", async (clientId) => {
  expect(
    await verifyCommerceRequest(
      await request({ azp: clientId }),
      "write",
    ),
  ).toMatchObject({ application: "marketplace", clientId, subject: "user" });
});
it.each([
  { azp: "gorth-online-marketplace-solution-local-attacker" },
  { azp: "gorth-interactive-messaging-portal-local" },
  { azp: "unbound-new-app", scope: "new-storefront:write" },
  { azp: undefined, client_id: "gorth-online-marketplace-solution-local" },
  { azp: "gorth-restaurant-chain-management-system", client_id: "gorth-online-marketplace-solution-local" },
  { scope: "restaurant:write" },
  { scope: "marketplace:read" },
  { azp: "toString" },
])(
  "does not turn local support into a client/scope bypass: %j",
  async (claims) => {
    await expect(
      verifyCommerceRequest(await request(claims), "write"),
    ).rejects.toBeDefined();
  },
);

it("accepts an explicitly bound replacement client but cannot borrow another namespace", async () => {
  expect(
    await verifyCommerceRequest(
      await request({ azp: "marketplace-production-v2" }),
      "write",
    ),
  ).toMatchObject({
    application: "marketplace",
    clientId: "marketplace-production-v2",
  });
  await expect(
    verifyCommerceRequest(
      await request({
        azp: "marketplace-production-v2",
        scope: "restaurant:write",
      }),
      "write",
    ),
  ).rejects.toBeDefined();
  await expect(
    verifyCommerceRequest(
      await request({
        azp: "marketplace-production-v2-foreign",
      }),
      "write",
    ),
  ).rejects.toBeDefined();
});

it("accepts a new namespace only with its local binding and exact operation scope", async () => {
  const azp = "new-commerce-app";
  await expect(
    verifyCommerceRequest(await request({ azp, scope: "new-storefront:write" }), "write"),
  ).resolves.toMatchObject({ application: "new-storefront", clientId: azp });
  await expect(
    verifyCommerceRequest(await request({ azp, scope: "new-storefront:read marketplace:write" }), "write"),
  ).rejects.toMatchObject({ statusCode: 403 });
});

it("requires both the exact scope and an enabled local binding for the Payment machine route", async () => {
  const scope = "commerce:payment:sync";
  const grant = { azp: "payment-backend", sub: "payment-backend", sid: undefined, scope };
  await expect(
    verifyCommerceRequest(await request(grant), "write", scope),
  ).resolves.toMatchObject({ application: null, clientId: "payment-backend" });
  await expect(
    verifyCommerceRequest(await request({ ...grant, scope: "marketplace:write" }), "write", scope),
  ).rejects.toBeDefined();
  await expect(
    verifyCommerceRequest(
      await request({ ...grant, azp: "other-backend", sub: "other-backend" }),
      "write",
      scope,
    ),
  ).rejects.toBeDefined();
});
