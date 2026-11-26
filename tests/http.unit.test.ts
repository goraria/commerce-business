import { H3 } from "nitro/h3";
import { it, expect } from "vitest";
import http from "@/middlewares/http";
import errorHandler from "@/app/error";
it("preserves original JSON bytes after enforcing the body limit", async () => {
  const app = new H3({ onError: errorHandler, silent: true });
  app.use(http);
  app.post("/echo", async (e) => new Response(await e.req.text()));
  const raw = '{ "value": "é", "price": 1.00 }\r\n';
  const r = await app.request("/echo", { method: "POST", body: raw });
  expect(await r.text()).toBe(raw);
  expect(r.headers.get("cache-control")).toBe("no-store");
  expect(r.headers.get("x-content-type-options")).toBe("nosniff");
});
it("rejects oversized bodies before a domain handler runs", async () => {
  let calls = 0;
  const app = new H3({ onError: errorHandler, silent: true });
  app.use(http);
  app.post("/echo", () => {
    calls++;
    return "accepted";
  });
  const r = await app.request("/echo", {
    method: "POST",
    body: "x".repeat(1048577),
  });
  expect(r.status).toBe(413);
  expect(calls).toBe(0);
  expect(r.headers.get("cache-control")).toBe("no-store");
});
