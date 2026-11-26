import { expect, it } from "vitest";
import { HTTPError, H3 } from "nitro/h3";
import { z } from "@gorth-com/structure/cores/zod";
import errorHandler from "@/app/error";
import { authenticationFailure } from "@/lib/auth/verification";
import { CommerceError } from "@/lib/errors";
it("maps native OAuth APIError status codes without treating invalid credentials as an outage", () => {
  expect(authenticationFailure({ statusCode: 401 }).status).toBe(401);
  expect(authenticationFailure({ statusCode: 403 }).status).toBe(403);
  expect(
    authenticationFailure(new TypeError("network unavailable")).status,
  ).toBe(503);
});
it("unwraps H3-wrapped validation errors", async () => {
  const app = new H3({ onError: errorHandler, silent: true });
  app.get("/", () => z.number().parse("invalid"));
  expect((await app.request("/")).status).toBe(422);
});
it("unwraps domain errors while preserving status", async () => {
  const app = new H3({ onError: errorHandler, silent: true });
  app.get("/", () => {
    throw new CommerceError(409, "version_conflict");
  });
  expect((await app.request("/")).status).toBe(409);
});
it("preserves protocol headers on intentional HTTP errors", () => {
  expect(
    errorHandler(
      new HTTPError({ status: 401, headers: { "WWW-Authenticate": "Bearer" } }),
    ).headers.get("www-authenticate"),
  ).toBe("Bearer");
});
