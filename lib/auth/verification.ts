import { isResourceServerOrigin } from "@gorth-com/principle/modules/http/resource-origin";
import { resourceJwtOptions } from "@gorth-com/structure/modules/auth/server/resource-jwt";
import {
  createResourceServerProtocol,
  readBearerResourceRequest,
  verifyBearerResourceRequest,
} from "@/lib/auth/resource-server";
import {
  getPlatformClient,
  getPlatformServiceOrigin,
} from "@/lib/auth/platform-application";
import {
  createInsufficientScopeError,
  isInsufficientScopeError,
} from "better-auth/oauth2";
import { authUrl, nodeEnv } from "@/utils/environment";
import { fail, CommerceError } from "@/lib/errors";

const protocol = createResourceServerProtocol(authUrl, getPlatformServiceOrigin);
export const serviceResourceMetadata = protocol.metadata;
export async function verifyCommerceRequest(
  request: Request,
  access: "read" | "write",
  machineScope?: string,
) {
  const input = readBearerResourceRequest(request);
  if (!authUrl) fail(503, "auth_not_configured");
  const auth = new URL(authUrl),
    aud = new URL(await getPlatformServiceOrigin());
  if (
    ![auth, aud].every((url) =>
      isResourceServerOrigin(url, nodeEnv !== "production")
    )
  )
    fail(503, "invalid_auth_configuration");
  const claims = await verifyBearerResourceRequest(input, {
    jwksUrl: new URL("/auth/jwks", auth).href,
    verifyOptions: resourceJwtOptions(new URL("/auth", auth).href, aud.origin, {
      requiredClaims: ["iss", "aud", "sub", "azp", "iat", "exp"],
      maxTokenAge: 600,
      clockTolerance: 0,
    }),
    requiredScopes: machineScope ? [machineScope] : undefined,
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
  const clientId = claims.azp;
  if (typeof clientId !== "string" || !clientId || clientId.length > 255)
    fail(401, "invalid_access_token");
  if (machineScope) {
    if (
      claims.sid !== undefined ||
      claims.sub !== clientId ||
      (claims.status !== undefined && claims.status !== "active") ||
      request.headers.has("cookie") ||
      request.headers.has("origin") ||
      request.headers.has("sec-fetch-site")
    )
      fail(403, "machine_required");
    if (!(await getPlatformClient(clientId))?.machineEnabled)
      fail(403, "client_not_allowed");
    return {
      subject: claims.sub,
      clientId,
      application: null,
      token: input.authorizationHeader.slice(7),
    };
  }
  const client = await getPlatformClient(clientId);
  const application = client?.application;
  if (!client?.userEnabled || !application) fail(403, "client_not_allowed");
  const requiredScope = `${application}:${access}`;
  if (
    typeof claims.scope !== "string" ||
    !claims.scope.split(" ").includes(requiredScope)
  )
    throw createInsufficientScopeError([requiredScope]);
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
