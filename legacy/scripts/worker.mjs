import { clientCredentialsTokenRequest } from "better-auth/oauth2";
import {
  authUrl,
  serviceUrl,
  nodeEnv,
  oauthClientId,
  oauthClientSecret,
  oauthTokenEndpointAuthMethod,
} from "../utils/environment.ts";
function origin(raw) {
  const u = new URL(raw);
  if (
    u.username ||
    u.password ||
    u.pathname !== "/" ||
    u.search ||
    u.hash ||
    (u.protocol !== "https:" &&
      !(
        nodeEnv !== "production" &&
        u.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)
      ))
  )
    throw new Error("Invalid configured origin");
  return u.origin;
}
const authority = origin(authUrl),
  resource = origin(serviceUrl);
if (
  !oauthClientId ||
  !oauthClientSecret ||
  !["client_secret_post", "client_secret_basic"].includes(
    oauthTokenEndpointAuthMethod,
  )
)
  throw new Error("Configure the existing confidential Commerce OAuth client");
let stopped = false,
  busy = false,
  cached = null;
async function accessToken() {
  if (cached && cached.until > Date.now() + 30000) return cached.token;
  const tokenEndpoint = new URL("/auth/oauth2/token", authority).href;
  const input = await clientCredentialsTokenRequest({
    options: { clientId: oauthClientId, clientSecret: oauthClientSecret },
    tokenEndpoint,
    tokenEndpointAuth: { method: oauthTokenEndpointAuthMethod },
    scope: "commerce:maintenance",
    resource,
  });
  const response = await fetch(tokenEndpoint, {
    method: "POST",
    headers: input.headers,
    body: input.body,
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  const grant = await response.json();
  if (
    !response.ok ||
    grant.token_type !== "Bearer" ||
    typeof grant.access_token !== "string" ||
    !Number.isInteger(grant.expires_in) ||
    grant.expires_in < 1 ||
    grant.expires_in > 600
  )
    throw new Error("Worker grant unavailable");
  cached = {
    token: grant.access_token,
    until: Date.now() + grant.expires_in * 1000,
  };
  return cached.token;
}
async function tick() {
  if (stopped || busy) return;
  busy = true;
  try {
    const r = await fetch(new URL("/commerce/maintenance/expire", resource), {
      method: "POST",
      headers: { Authorization: "Bearer " + (await accessToken()) },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(30000),
    });
    if (!r.ok) {
      if (r.status === 401) cached = null;
      throw new Error("Maintenance unavailable");
    }
    const v = await r.json();
    console.log("Commerce maintenance", { expired: v.data?.expired });
  } catch {
    console.error("Commerce maintenance unavailable; retry on next tick");
  } finally {
    busy = false;
  }
}
await tick();
if (!process.argv.includes("--once")) {
  const timer = setInterval(() => void tick(), 30000);
  for (const signal of ["SIGINT", "SIGTERM"])
    process.on(signal, () => {
      stopped = true;
      clearInterval(timer);
    });
}
