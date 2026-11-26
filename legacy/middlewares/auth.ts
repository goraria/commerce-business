import type { Middleware } from "nitro/h3";
import type { AppEvent } from "@/types/auth";
import {
  verifyCommerceRequest,
  authenticationFailure,
} from "@/lib/auth/verification";
import { getServiceUser } from "@/services/auth-user";
export function requireAuth(access: "read" | "write" = "read"): Middleware {
  return async (event: AppEvent, next) => {
    try {
      const v = await verifyCommerceRequest(event.req, access);
      const u = await getServiceUser(v.subject, v.token);
      event.context.actor = {
        id: u.id,
        subject: v.subject,
        application: v.application!,
        sessionKey: v.sessionKey ?? v.token,
        expiresAt: v.expiresAt,
      };
    } catch (e) {
      return authenticationFailure(e);
    }
    return next();
  };
}
export function requireMachine(scope: string): Middleware {
  return async (event: AppEvent, next) => {
    try {
      const v = await verifyCommerceRequest(event.req, "write", scope);
      event.context.machine = v.clientId;
    } catch (e) {
      return authenticationFailure(e);
    }
    return next();
  };
}
