import { Hono } from "hono";
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { exportJWK, generateKeyPair, SignJWT } from "@gorth-com/principle/cores/jose";

const fixtures = vi.hoisted(() => ({
  items: [{
    id: "5eeda110-0000-4000-8000-000000000001",
    clientId: "consumer-client",
    application: "task",
    enabled: true,
    machineEnabled: false,
    sortOrder: 0,
  }],
  list: vi.fn(),
  reorder: vi.fn(),
  update: vi.fn(),
}));

vi.mock("@/models/platform-application", () => ({
  rawListPlatformApplicationsManagement: fixtures.list,
  rawReorderPlatformApplicationsManagement: fixtures.reorder,
  rawUpdatePlatformApplicationManagement: fixtures.update,
}));
vi.mock("@/utils/environment", () => ({
  authUrl: "https://auth.example.test",
  isProduction: true,
}));
vi.mock("@/lib/auth/platform-application", () => ({
  getPlatformServiceOrigin: async () => "https://service.example.test",
}));

import { platformApplicationRoute } from "@/routes/platform-application";

const route = "/internal/platform-application";
const router = new Hono().route(route, platformApplicationRoute);
let keys: Awaited<ReturnType<typeof generateKeyPair>>;
let jwk: Awaited<ReturnType<typeof exportJWK>>;

beforeAll(async () => {
  keys = await generateKeyPair("ES256");
  jwk = { ...(await exportJWK(keys.publicKey)), alg: "ES256", kid: "fixture-platform-management" };
});

beforeEach(() => {
  fixtures.list.mockReset().mockResolvedValue(fixtures.items);
  fixtures.reorder.mockReset().mockResolvedValue(fixtures.items);
  fixtures.update.mockReset().mockResolvedValue({ result: "updated", items: fixtures.items });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (request) => {
    const url = request instanceof Request ? request.url : String(request);
    if (url !== "https://auth.example.test/auth/jwks") throw new Error("Unexpected auth request");
    return Response.json({ keys: [jwk] });
  });
});

async function token(claims: Record<string, unknown> = {}, typ = "at+jwt") {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    iss: "https://auth.example.test/auth",
    aud: "https://service.example.test",
    azp: "sso-platform-administration",
    sub: "sso-platform-administration",
    iat: now,
    exp: now + 60,
    scope: "service:sso:read",
    "urn:gorth:platform-application:management": true,
    ...claims,
  }).setProtectedHeader({ alg: "ES256", kid: jwk.kid, typ }).sign(keys.privateKey);
}

function request(value: string, body?: object, extra?: Record<string, string>) {
  return router.request(route, {
    method: body ? "PATCH" : "GET",
    headers: {
      Authorization: "Bearer " + value,
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...extra,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

it("reads privately and requires a separate scope for writes", async () => {
  const read = await token();
  const result = await request(read);
  expect(result.status).toBe(200);
  expect(result.headers.get("Cache-Control")).toBe("no-store");
  expect(await result.json()).toEqual({ items: fixtures.items });
  expect((await request(read, { id: fixtures.items[0]!.id, enabled: false })).status).toBe(403);
  expect(fixtures.update).not.toHaveBeenCalled();
});

it("limits administration to tokens with the signed management claim and matching audience and type", async () => {
  const missing = await router.request(route);
  expect(missing.status).toBe(401);
  expect(missing.headers.get("WWW-Authenticate")).toContain("Bearer");
  expect((await request(await token({
    azp: "consumer-client",
    sub: "consumer-client",
    "urn:gorth:platform-application:management": undefined,
  }))).status).toBe(403);
  expect((await request(await token({ sub: "user-subject" }))).status).toBe(403);
  expect((await request(await token({ sid: "user-session" }))).status).toBe(403);
  expect((await request(await token({ aud: "https://other.example.test" }))).status).toBe(401);
  expect((await request(await token({}, "JWT"))).status).toBe(401);
  expect((await request(await token(), undefined, { Origin: "https://auth.example.test" })).status).toBe(403);
  expect(fixtures.list).not.toHaveBeenCalled();
});

it("only accepts full unique reorders and reports stale writes", async () => {
  const write = await token({ scope: "service:sso:write" });
  const id = fixtures.items[0]!.id;
  expect((await request(write, { before: [id, id], after: [id, id] })).status).toBe(400);
  expect((await request(write, { before: [id], after: [] })).status).toBe(400);
  expect(fixtures.reorder).not.toHaveBeenCalled();
  fixtures.reorder.mockResolvedValueOnce(undefined);
  const stale = await request(write, { before: [id], after: [id] });
  expect(stale.status).toBe(409);
  expect(await stale.json()).toEqual({ error: "platform_application_order_changed" });
  expect((await request(write, { before: [id], after: [id] })).status).toBe(200);
  expect(fixtures.reorder).toHaveBeenCalledWith({ before: [id], after: [id] });
});

it("lets the authorized machine change only the platform flags and rejects extra fields", async () => {
  const write = await token({ scope: "service:sso:write" });
  const id = fixtures.items[0]!.id;
  expect((await request(write, { id })).status).toBe(400);
  expect((await request(write, { id, enabled: false, clientId: "different" })).status).toBe(400);
  expect(fixtures.update).not.toHaveBeenCalled();
  expect((await request(write, { id, enabled: false })).status).toBe(200);
  expect(fixtures.update).toHaveBeenCalledWith({ id, enabled: false });
});
