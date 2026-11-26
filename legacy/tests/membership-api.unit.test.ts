import { beforeEach, expect, it, vi } from "vitest";
import { H3 } from "nitro/h3";
import type { AppEvent } from "@/types/auth";

vi.mock("@/services/store-membership", () => ({
  getStoreAccess: vi.fn(),
  listStoreMembers: vi.fn(),
  setStoreMember: vi.fn(),
}));

import * as service from "@/services/store-membership";
import * as controller from "@/controllers/store-membership";
import errorHandler from "@/app/error";

const orgId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const storeId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const userId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const actor = { id: userId, subject: "membership-http-test", application: "restaurant" };
const base = `/commerce/merchant/${orgId}/store/${storeId}`;

function app() {
  const api = new H3({ onError: errorHandler, silent: true });
  // Inject a verified actor only in this controller test; production routes keep requireAuth.
  api.use((e) => { (e as AppEvent).context.actor = actor; });
  api.get("/commerce/merchant/:merchantId/store/:storeId/access", controller.getStoreAccess);
  api.get("/commerce/merchant/:merchantId/store/:storeId/member", controller.listStoreMembers);
  api.put("/commerce/merchant/:merchantId/store/:storeId/member", controller.setStoreMember);
  return api;
}

beforeEach(() => { vi.clearAllMocks(); });

it("binds effective access to path org/store and defaults to read", async () => {
  vi.mocked(service.getStoreAccess).mockResolvedValue({ orgRole: "member", role: "staff", storeId });
  const response = await app().request(`${base}/access`);
  expect(response.status).toBe(200);
  expect(service.getStoreAccess).toHaveBeenCalledWith(actor, orgId, storeId, "read");
  expect(await response.json()).toEqual({ data: { orgRole: "member", role: "staff", storeId } });
});

it("rejects org-admin roles at the branch HTTP boundary before mutation", async () => {
  const response = await app().request(`${base}/member`, {
    method: "PUT", headers: { "content-type": "application/json" },
    body: JSON.stringify({ userId, role: "admin" }),
  });
  expect(response.status).toBe(422);
  expect(service.setStoreMember).not.toHaveBeenCalled();
});

it("rejects a forged org identity in the assignment body", async () => {
  const response = await app().request(`${base}/member`, {
    method: "PUT", headers: { "content-type": "application/json" },
    body: JSON.stringify({ userId, role: "staff", orgId: userId }),
  });
  expect(response.status).toBe(422);
  expect(service.setStoreMember).not.toHaveBeenCalled();
});

it("preserves search, paging and the scoped total for member lists", async () => {
  const pagination = { total: 12, limit: 10, offset: 10, hasMore: false };
  vi.mocked(service.listStoreMembers).mockResolvedValue({ data: [], pagination });
  const response = await app().request(`${base}/member?q=alex&limit=10&offset=10`);
  expect(response.status).toBe(200);
  expect(service.listStoreMembers).toHaveBeenCalledWith(actor, orgId, storeId,
    expect.objectContaining({ q: "alex", limit: 10, offset: 10 }));
  expect(await response.json()).toEqual({ data: [], pagination });
});

it("rejects malformed branch identifiers before entering the service", async () => {
  const response = await app().request(`/commerce/merchant/${orgId}/store/not-a-uuid/access`);
  expect(response.status).toBe(422);
  expect(service.getStoreAccess).not.toHaveBeenCalled();
});
