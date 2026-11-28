import { getServiceOrigin } from "@/modules/structure/sso-directory";
import { authUrl } from "@/utils/environment";
import { parseCommerceGrants } from "@/lib/auth/authorization";
import { fail } from "@/lib/errors";
export async function getCommerceAuthorization(
  subject: string,
  clientId: string,
  token: string,
) {
  if (!authUrl) fail(503, "sso_authorization_not_configured");
  const serviceUrl = await getServiceOrigin("commerce");
  let response: Response;
  try {
    response = await fetch(new URL("/external/organization/authorization", authUrl), {
      headers: {
        Authorization: "Bearer " + token,
        "x-oauth-resource": new URL(serviceUrl).origin,
        "x-oauth-client-id": clientId,
      },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    fail(503, "sso_authorization_unavailable");
  }
  if (!response.ok)
    fail(
      response.status === 401 ? 401 : response.status === 403 ? 403 : 503,
      "sso_authorization_unavailable",
    );
  const reader = response.body?.getReader();
  if (!reader) fail(503, "invalid_sso_authorization");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 1024 * 1024) {
        await reader.cancel();
        fail(503, "sso_authorization_too_large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  let value: {
    subject?: unknown;
    audience?: unknown;
    authorization_details?: unknown;
  };
  try {
    value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    fail(503, "invalid_sso_authorization");
  }
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    value.subject !== subject ||
    value.audience !== new URL(serviceUrl).origin
  )
    fail(503, "sso_authorization_subject_mismatch");
  return parseCommerceGrants(
    value.authorization_details,
    new URL(serviceUrl).origin,
  );
}
