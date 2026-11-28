import { beforeEach, expect, it, vi } from "vitest";
vi.mock("@/modules/structure/sso-directory", () => ({
  getServiceOrigin: async (key: string) => {
    const origins: Record<string, string> = {"commerce":"https://commerce.test"};
    if (!origins[key]) throw new Error("Unregistered fixture service");
    return origins[key];
  },
  getApplicationOrigin: async (key: string) => {
    const origins: Record<string, string> = {"commerce":"https://commerce.test"};
    if (!origins[key]) throw new Error("Unregistered fixture application");
    return origins[key];
  },
}));
vi.mock("@/utils/environment", () => ({
  oauthClientBindings: undefined,
  authUrl: "https://sso.test",
  serviceUrl: "https://commerce.test",
}));
import {
  parseCommerceGrants,
  assertExternalPermission,
  permissionActions,
} from "@/lib/auth/authorization";
import { getCommerceAuthorization } from "@/services/sso-access";
const org = crypto.randomUUID(),
  team = crypto.randomUUID(),
  audience = "https://commerce.test";
const detail = {
  type: "commerce",
  locations: [audience],
  organization_id: org,
  team_id: team,
  actions: ["inventory:write"],
};
beforeEach(() => vi.restoreAllMocks());
it("binds capabilities to exact resource, organization and branch", () => {
  const grants = parseCommerceGrants([detail], audience);
  expect(() =>
    assertExternalPermission(grants, org, team, ["inventory:write"]),
  ).not.toThrow();
  for (const [o, t, a] of [
    [crypto.randomUUID(), team, "inventory:write"],
    [org, crypto.randomUUID(), "inventory:write"],
    [org, team, "finance:write"],
    [org, undefined, "inventory:write"],
  ] as const)
    expect(() => assertExternalPermission(grants, o, t, [a])).toThrow();
  expect(parseCommerceGrants([detail], "https://elsewhere.test")).toEqual([]);
});
it("allows organization-wide administration without team membership", () => {
  const grants = parseCommerceGrants(
    [{ ...detail, team_id: undefined, actions: ["*"] }],
    audience,
  );
  expect(() =>
    assertExternalPermission(grants, org, crypto.randomUUID(), ["manage"]),
  ).not.toThrow();
  expect(() =>
    assertExternalPermission(grants, crypto.randomUUID(), team, ["manage"]),
  ).toThrow();
});
it("read does not authorize writes and branch management does not grant organization management", () => {
  const grants = parseCommerceGrants(
    [{ ...detail, actions: ["read", "manage"] }],
    audience,
  );
  expect(() =>
    assertExternalPermission(grants, org, team, ["read"]),
  ).not.toThrow();
  expect(() =>
    assertExternalPermission(grants, org, team, ["finance:read"]),
  ).toThrow();
  expect(() =>
    assertExternalPermission(grants, org, team, ["order:write"]),
  ).toThrow();
  expect(() =>
    assertExternalPermission(grants, org, undefined, ["manage"]),
  ).toThrow();
  expect(permissionActions(["support", "inventory"], "write")).toEqual([
    "order:write",
    "inventory:write",
  ]);
});
it.each([
  null,
  {},
  [{}, { ...detail, actions: ["superuser"] }],
  [{ ...detail, organization_id: "invalid" }],
  [{ ...detail, role: "owner" }],
  Array(2001).fill(detail),
])("rejects malformed authority data %j", (value) =>
  expect(() => parseCommerceGrants(value, audience)).toThrow(),
);
it("ignores unrelated detail types and absent grants", () => {
  expect(parseCommerceGrants([{ type: "other" }], audience)).toEqual([]);
  expect(parseCommerceGrants(undefined, audience)).toEqual([]);
});
it("forwards bearer only to configured SSO, without cookies or arbitrary URL", async () => {
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(
      Response.json({
        subject: "u",
        audience,
        authorization_details: [detail],
      }),
    );
  expect(await getCommerceAuthorization("u", "client", "token")).toHaveLength(
    1,
  );
  expect(fetch).toHaveBeenCalledWith(
    new URL("https://sso.test/external/organization/authorization"),
    expect.objectContaining({
      cache: "no-store",
      redirect: "error",
      headers: {
        Authorization: "Bearer token",
        "x-oauth-resource": audience,
        "x-oauth-client-id": "client",
      },
    }),
  );
});
it.each([401, 403, 500])("fails closed when SSO returns %i", async (status) => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(null, { status }),
  );
  await expect(
    getCommerceAuthorization("u", "client", "token"),
  ).rejects.toMatchObject({ status: status === 500 ? 503 : status });
});
it("fails closed on network errors and mismatched subjects", async () => {
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(new Error("offline"));
  await expect(
    getCommerceAuthorization("u", "client", "token"),
  ).rejects.toMatchObject({ status: 503 });
  fetch.mockResolvedValue(
    Response.json({
      subject: "attacker",
      audience,
      authorization_details: [detail],
    }),
  );
  await expect(
    getCommerceAuthorization("u", "client", "token"),
  ).rejects.toMatchObject({ status: 503 });
  fetch.mockResolvedValue(
    Response.json({
      subject: "u",
      audience: "https://elsewhere.test",
      authorization_details: [detail],
    }),
  );
  await expect(
    getCommerceAuthorization("u", "client", "token"),
  ).rejects.toMatchObject({ status: 503 });
});
it("rejects an oversized response", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(" ".repeat(1024 * 1024 + 1)),
  );
  await expect(
    getCommerceAuthorization("u", "client", "token"),
  ).rejects.toMatchObject({ status: 503 });
});
