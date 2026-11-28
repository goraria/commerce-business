import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import {
  generateKeyPair,
  exportJWK,
  SignJWT,
} from "@gorth-com/structure/cores/jose";
vi.mock("@/modules/structure/sso-directory", () => ({
  getServiceClientApplication: async (_service: string, _audience: string, id: string) =>
    ["gorth-online-marketplace-solution", "gorth-online-marketplace-solution-local", "marketplace-production-v2"].includes(id)
      ? "marketplace"
      : id === "gorth-restaurant-chain-management-system" ? "restaurant" : undefined,
  getServiceOrigin: async (key: string) => {
    const origins: Record<string, string> = {
      commerce: "https://commerce.fixture.test",
    };
    if (!origins[key]) throw new Error("Unregistered fixture service");
    return origins[key];
  },
  getApplicationOrigin: async (key: string) => {
    const origins: Record<string, string> = {
      commerce: "https://commerce.fixture.test",
    };
    if (!origins[key]) throw new Error("Unregistered fixture application");
    return origins[key];
  },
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
      client_id: "gorth-online-marketplace-solution-local",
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
      await request({ client_id: clientId }),
      "write",
    ),
  ).toMatchObject({ application: "marketplace", clientId, subject: "user" });
});
it.each([
  { client_id: "gorth-online-marketplace-solution-local-attacker" },
  { client_id: "gorth-interactive-messaging-portal-local" },
  { scope: "restaurant:write" },
  { scope: "marketplace:read" },
  { client_id: "toString" },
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
      await request({ client_id: "marketplace-production-v2" }),
      "write",
    ),
  ).toMatchObject({
    application: "marketplace",
    clientId: "marketplace-production-v2",
  });
  await expect(
    verifyCommerceRequest(
      await request({
        client_id: "marketplace-production-v2",
        scope: "restaurant:write",
      }),
      "write",
    ),
  ).rejects.toBeDefined();
  await expect(
    verifyCommerceRequest(
      await request({
        client_id: "marketplace-production-v2-foreign",
      }),
      "write",
    ),
  ).rejects.toBeDefined();
});
