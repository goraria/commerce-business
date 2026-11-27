import type { Binding, Event } from "@/utils/interface";
import type { MiddlewareHandler } from "hono";

import {
  verifyCommerceRequest,
  authenticationFailure,
} from "@/lib/auth/verification";
import { getServiceUser } from "@/services/auth-user";
import { getCommerceAuthorization } from "@/services/sso-access";
export function requireAuth(access: "read" | "write" = "read"): MiddlewareHandler<Binding> {
  return createHonoRequestGuard<NonNullable<Event["var"]["actor"]>
  >({
    async verify(request) {
      const v = await verifyCommerceRequest(request, access);
      const u = await getServiceUser(v.subject, v.token);
      return {
        id: u.id,
        subject: v.subject,
        application: v.application!,
        grants: await getCommerceAuthorization(v.subject, v.clientId, v.token),
      };
    },
    failure: authenticationFailure,
    assign(event, actor) {
      event.set("actor", actor);
    },
  });
}
export function requireMachine(scope: string): MiddlewareHandler<Binding> {
  return createHonoRequestGuard<Awaited<ReturnType<typeof verifyCommerceRequest>>
  >({
    verify: (request) => verifyCommerceRequest(request, "write", scope),
    failure: authenticationFailure,
    assign(event, identity) {
      event.set("machine", identity.clientId);
    },
  });
}

function createHonoRequestGuard<Auth>(options: {
  verify: (request: Request) => Promise<Auth>
  failure: (error: unknown) => Response
  assign: (context: Event, identity: Auth) => void
}): MiddlewareHandler<Binding> {
  return async (context, next) => {
    let identity: Auth
    try {
      identity = await options.verify(context.req.raw)
    } catch (error) {
      return options.failure(error)
    }
    options.assign(context, identity)
    await next()
  }
}
