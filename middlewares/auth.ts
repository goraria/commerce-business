import type { ApiEnv } from "@/types/auth";
import type { MiddlewareHandler } from "hono";
import type { ApiContext } from "@/types/auth";
import {
  verifyCommerceRequest,
  authenticationFailure,
} from "@/lib/auth/verification";
import { getServiceUser } from "@/services/auth-user";
import { getCommerceAuthorization } from "@/services/sso-access";
export function requireAuth(access: "read" | "write" = "read"): MiddlewareHandler<ApiEnv> {
  return createHonoRequestGuard<NonNullable<ApiContext["var"]["actor"]>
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
export function requireMachine(scope: string): MiddlewareHandler<ApiEnv> {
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
  assign: (context: ApiContext, identity: Auth) => void
}): MiddlewareHandler<ApiEnv> {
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
