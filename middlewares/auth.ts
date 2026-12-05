import type { Binding, Event } from "@/modules/utils/interface";
import { createHonoRequestGuard } from "@gorth-com/principle/modules/http/request-guard";
import type { MiddlewareHandler } from "hono";

import {
  verifyCommerceRequest,
  authenticationFailure,
} from "@/lib/auth/verification";
import { getServiceUser } from "@/services/auth-user";
import { getCommerceAuthorization } from "@/services/sso-access";
export function requireAuth(access: "read" | "write" = "read"): MiddlewareHandler<Binding> {
  return createHonoRequestGuard<NonNullable<Event["var"]["actor"]>, Binding>({
    async verify(request) {
      const v = await verifyCommerceRequest(request, access);
      const u = await getServiceUser(v.subject, v.token);
      return {
        id: u.id,
        subject: v.subject,
        application: v.application!,
        grants: await getCommerceAuthorization(v.subject, v.token),
      };
    },
    failure: authenticationFailure,
    assign(event, actor) {
      event.set("actor", actor);
    },
  });
}
export function requireMachine(scope: string): MiddlewareHandler<Binding> {
  return createHonoRequestGuard<Awaited<ReturnType<typeof verifyCommerceRequest>>, Binding>({
    verify: (request) => verifyCommerceRequest(request, "write", scope),
    failure: authenticationFailure,
    assign(event, identity) {
      event.set("machine", identity.clientId);
    },
  });
}
