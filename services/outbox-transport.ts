import { clientCredentialsTokenRequest } from "better-auth/oauth2";
import { authUrl, oauthClientId, oauthClientSecret } from "@/utils/environment";
import { getApplicationOrigin, getServiceOrigin } from "@/modules/structure/sso-directory";
import { machineTokenResponse, recipientResponse, type OutboxDelivery } from "@/schemas/outbox";
import { fail } from "@/lib/errors";

async function machineToken(resource: string, scope: string, maxTtl = 600) {
  if (!authUrl || !oauthClientId || !oauthClientSecret)
    fail(503, "commerce_backend_oauth_not_configured");
  // Validate the trusted bootstrap through the same directory contract before sending credentials.
  await getServiceOrigin("commerce");
  const endpoint = new URL("/auth/oauth2/token", authUrl).href;
  const request = await clientCredentialsTokenRequest({
    options: { clientId: oauthClientId, clientSecret: oauthClientSecret }, tokenEndpoint: endpoint,
    tokenEndpointAuth: { method: "client_secret_basic" },
    resource, scope,
  });
  const response = await fetch(endpoint, { method: "POST", headers: request.headers, body: request.body,
    redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10_000) });
  if (!response.ok) fail(503, "commerce_machine_grant_unavailable");
  const token = machineTokenResponse.parse(await response.json());
  if (token.expires_in > maxTtl) fail(503, "commerce_machine_grant_ttl");
  return token.access_token;
}

export async function getStaffRecipients(application: string, organizationId: string, teamId: string | null, capability: string) {
  const endpoint = new URL("/auth/commerce/notification-recipient", await getApplicationOrigin("sso"));
  const token = await machineToken(endpoint.href, "commerce:notification:recipient", 120);
  endpoint.searchParams.set("application", application);
  endpoint.searchParams.set("organizationId", organizationId);
  endpoint.searchParams.set("capability", capability);
  if (teamId) endpoint.searchParams.set("teamId", teamId);
  const response = await fetch(endpoint, { headers: { Authorization: "Bearer " + token },
    redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10_000) });
  if (!response.ok) fail(503, "commerce_recipients_unavailable");
  return recipientResponse.parse(await response.json()).recipients;
}

export async function deliverOutbox(delivery: OutboxDelivery) {
  const origin = await getServiceOrigin(delivery.target);
  const scope = delivery.application + (delivery.target === "notify" ? ":notification:publish" : ":discovery:write");
  const token = await machineToken(origin, scope);
  const endpoint = new URL(delivery.target === "notify" ? "/notification/event" : "/discovery/sync", origin);
  const response = await fetch(endpoint, { method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(delivery.target === "notify" ? delivery.payload : [delivery.payload]),
    redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10_000) });
  if (!response.ok) fail(503, "commerce_outbox_delivery_rejected");
  const result = await response.json() as { id?: unknown; accepted?: unknown };
  if (delivery.target === "notify" ? typeof result.id !== "string" : result.accepted !== 1)
    fail(503, "commerce_outbox_invalid_ack");
}
