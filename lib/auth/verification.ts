import {
  createResourceServerProtocol,
  readBearerResourceRequest,
  verifyBearerResourceRequest,
} from "@/modules/structure/resource-server";
import {
  getServiceClientApplication,
  getServiceOrigin,
  requireServiceMachineBinding,
} from "@/modules/structure/sso-directory";
import {
  createInsufficientScopeError,
  isInsufficientScopeError,
} from "better-auth/oauth2";
import { authUrl, nodeEnv } from "@/utils/environment";
import { fail, CommerceError } from "@/lib/errors";

const protocol = createResourceServerProtocol(authUrl, () => getServiceOrigin("commerce"));
export const serviceResourceMetadata = protocol.metadata;
export async function verifyCommerceRequest(
  request: Request,
  access: "read" | "write",
  machineScope?: string,
) {
  const input = readBearerResourceRequest(request);
  if (!authUrl) fail(503, "auth_not_configured");
  const auth = new URL(authUrl),
    aud = new URL(await getServiceOrigin("commerce"));
  for (const u of [auth, aud])
    if (
      u.username ||
      u.password ||
      u.search ||
      u.hash ||
      u.pathname !== "/" ||
      (u.protocol !== "https:" &&
        !(
          nodeEnv !== "production" &&
          u.protocol === "http:" &&
          ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)
        ))
    )
      fail(503, "invalid_auth_configuration");
  const claims = await verifyBearerResourceRequest(input, {
    jwksUrl: new URL("/auth/jwks", auth).href,
    verifyOptions: {
      issuer: new URL("/auth", auth).href,
      audience: aud.origin,
      typ: "at+jwt",
      algorithms: ["RS256", "ES256", "EdDSA"],
      requiredClaims: ["iss", "aud", "sub", "iat", "exp"],
      maxTokenAge: 600,
      clockTolerance: 0,
    },
    requiredScopes: machineScope ? [machineScope] : ["marketplace:" + access, "restaurant:" + access],
    isScopeSatisfied: (_r, g) =>
      machineScope
        ? g.has(machineScope)
        : g.has("marketplace:" + access) || g.has("restaurant:" + access),
  });
  if (
    typeof claims.sub !== "string" ||
    !claims.sub ||
    typeof claims.iat !== "number" ||
    typeof claims.exp !== "number" ||
    claims.exp <= claims.iat ||
    claims.exp - claims.iat > 600
  )
    fail(401, "invalid_access_token");
  const clientId = claims.client_id ?? claims.azp;
  if (typeof clientId !== "string") fail(403, "client_required");
  if (machineScope) {
    if (
      claims.sid !== undefined ||
      claims.sub !== clientId ||
      request.headers.has("cookie") ||
      request.headers.has("origin") ||
      request.headers.has("sec-fetch-site")
    )
      fail(403, "machine_required");
    await requireServiceMachineBinding("commerce", aud.origin, clientId);
    return {
      subject: claims.sub,
      clientId,
      application: null,
      token: input.authorizationHeader.slice(7),
    };
  }
  const registeredApp = await getServiceClientApplication("commerce", aud.origin, clientId);
  if (registeredApp !== "marketplace" && registeredApp !== "restaurant")
    fail(403, "client_not_allowed");
  const application: "marketplace" | "restaurant" = registeredApp;
  if (
    typeof claims.scope !== "string" ||
    !claims.scope.split(" ").includes(application + ":" + access)
  )
    throw createInsufficientScopeError([application + ":" + access]);
  if (claims.status !== undefined && claims.status !== "active")
    fail(403, "inactive_user");
  if (
    claims.sub === clientId ||
    (claims.sid !== undefined &&
      (typeof claims.sid !== "string" || !claims.sid))
  )
    fail(403, "user_identity_required");
  return {
    subject: claims.sub,
    clientId,
    application,
    token: input.authorizationHeader.slice(7),
    sessionKey:
      typeof claims.sid === "string" ? clientId + ":" + claims.sid : undefined,
    expiresAt: claims.exp * 1000,
  };
}
export function authenticationFailure(error: unknown, request: Request) {
  return protocol.challenge(authErrorResponse(error), error, request);
}

function authErrorResponse(error: unknown) {
  if (isInsufficientScopeError(error))
    return Response.json(
      { error: "insufficient_scope", scope: error.body?.scope },
      {
        status: 403,

      },
    );
  const nativeStatus = (error as { statusCode?: number })?.statusCode;
  const status =
    nativeStatus === 401 || nativeStatus === 403
      ? nativeStatus
      : error instanceof CommerceError
        ? error.status
        : typeof (error as any)?.code === "string" &&
            /^(ERR_JWT|ERR_JWS|ERR_JOSE|ERR_JWKS_NO_MATCHING_KEY)/.test(
              (error as any).code,
            )
          ? 401
          : 503;
  return Response.json(
    {
      error:
        status === 401
          ? "invalid_token"
          : status === 403
            ? "forbidden"
            : "auth_unavailable",
    },
    {
      status,
    },
  );
}
