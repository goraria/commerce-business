import { beforeEach, expect, it, vi } from "vitest";
const transport = vi.hoisted(() => ({ remote: vi.fn() }));
vi.mock("@/utils/environment", () => ({ authUrl: "https://outbox-sso.test", oauthClientId: "commerce-machine",
  oauthClientSecret: "fixture-secret" }));
vi.mock("@/modules/structure/sso-directory", () => ({
  getServiceOrigin: async (key: string) => "https://" + key + ".fixture.test",
  getApplicationOrigin: async () => "https://outbox-sso.test",
}));
import { deliverOutbox, getStaffRecipients } from "@/services/outbox-transport";
import { discoveryProduct, eventCapability } from "@/utils/outbox";
const product = { id: crypto.randomUUID(), title: "Public product", description: "Public description", version: 7,
  status: "active", merchant_id: crypto.randomUUID(), merchant_status: "active", kind: "physical" };
beforeEach(() => {
  transport.remote.mockReset().mockImplementation(async (url: URL | string) => String(url).endsWith("/auth/oauth2/token")
    ? Response.json({ access_token: "fixture-token", token_type: "Bearer", expires_in: 120 })
    : Response.json({ id: crypto.randomUUID(), accepted: 1, recipients: [] }));
  vi.stubGlobal("fetch", transport.remote);
});
it.each(["draft", "archived"])("emits a revisioned tombstone for %s products", status => {
  expect(discoveryProduct("event", { ...product, status })).toEqual({ id: "event", resourceType: "product",
    resourceId: product.id, revision: 7, operation: "delete" });
});
it("never indexes a product from an inactive merchant or includes private fields", () => {
  expect(discoveryProduct("event", { ...product, merchant_status: "disabled" })).not.toHaveProperty("document");
  const event = discoveryProduct("event", product);
  expect(event).toMatchObject({ revision: 7, operation: "upsert", document: { visibility: "public" } });
  expect(JSON.stringify(event)).not.toMatch(/email|secret|customer|price_minor/);
});
it("requests only the selected app namespace and resolves the delivery target from SSO", async () => {
  await deliverOutbox({ id: "delivery", target: "notify", application: "marketplace", payload: { title: "Update" } });
  const [url, init] = transport.remote.mock.calls[0]!;
  expect(String(url)).toBe("https://outbox-sso.test/auth/oauth2/token");
  const body = new URLSearchParams(init.body);
  expect(body.get("resource")).toBe("https://notify.fixture.test");
  expect(body.get("scope")).toBe("marketplace:notification:publish");
  expect(body.has("client_id")).toBe(false);
  expect(body.has("client_secret")).toBe(false);
  expect(new Headers(init.headers).get("authorization")).toBe(
    "Basic " + Buffer.from("commerce-machine:fixture-secret").toString("base64"),
  );
  expect(new Headers(transport.remote.mock.calls[1]![1].headers).get("authorization")).toBe("Bearer fixture-token");
  expect(transport.remote.mock.calls[1]![1]).toMatchObject({ redirect: "error", cache: "no-store" });
});
it("refuses to acknowledge a downstream rejection or invalid success body", async () => {
  const delivery = { id: "delivery", target: "discovery" as const, application: "marketplace" as const, payload: {} };
  transport.remote.mockResolvedValueOnce(Response.json({ access_token: "fixture-token", token_type: "Bearer", expires_in: 120 }))
    .mockResolvedValueOnce(Response.json({ error: "outage" }, { status: 503 }));
  await expect(deliverOutbox(delivery)).rejects.toMatchObject({ status: 503 });
  transport.remote.mockResolvedValueOnce(Response.json({ access_token: "fixture-token", token_type: "Bearer", expires_in: 120 }))
    .mockResolvedValueOnce(Response.json({ accepted: 0 }));
  await expect(deliverOutbox(delivery)).rejects.toMatchObject({ status: 503 });
});
it("limits the recipient resource token to 120 seconds and never calls SSO with a user cookie", async () => {
  await getStaffRecipients("marketplace", crypto.randomUUID(), null, "order");
  const body = new URLSearchParams(transport.remote.mock.calls[0]![1].body);
  expect(body.get("resource")).toBe("https://outbox-sso.test/auth/commerce/notification-recipient");
  expect(body.get("scope")).toBe("commerce:notification:recipient");
  expect(transport.remote.mock.calls[1]![1].headers).toEqual({ Authorization: "Bearer fixture-token" });
  transport.remote.mockResolvedValueOnce(Response.json({ access_token: "fixture-token", token_type: "Bearer", expires_in: 600 }));
  await expect(getStaffRecipients("marketplace", crypto.randomUUID(), null, "order")).rejects.toMatchObject({ status: 503 });
});
it("maps event permissions without treating finance or procurement as catalog events", () => {
  expect(eventCapability("commerce.tax.changed")).toBe("finance");
  expect(eventCapability("commerce.purchase.created")).toBe("procurement");
  expect(eventCapability("commerce.return.refunded")).toBe("order");
});
