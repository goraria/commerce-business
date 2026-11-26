import { sql } from "drizzle-orm";
import { rawRows } from "@/models/index"
import { fail } from "@/lib/errors"
import { authUrl } from "@/utils/environment";
import { ssoProfileInput } from "@/schemas/commerce";
export async function getServiceUser(subject: string, token: string) {
  const [old] = await rawRows(
    sql`SELECT * FROM commerce."user" WHERE external_user_id=${subject}`,
  );
  const age = old ? Date.now() - new Date(old.synced_at).getTime() : Infinity;
  if (old && age >= 0 && age < 600000) {
    if (old.status !== "active") fail(403, "inactive_user");
    return old;
  }
  const response = await fetch(new URL("/auth/oauth2/userinfo", authUrl), {
    headers: { Authorization: "Bearer " + token },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok)
    fail(response.status === 401 ? 401 : 503, "identity_unavailable");
  const profile = ssoProfileInput.parse(await response.json());
  if (profile.sub !== subject) fail(401, "subject_mismatch");
  const [u] = await rawRows(
    sql`INSERT INTO commerce."user"(external_user_id,email,name,status,email_verified) VALUES(${subject},${profile.email},${profile.name ?? ""},${profile.status},${profile.email_verified}) ON CONFLICT(external_user_id) DO UPDATE SET email=EXCLUDED.email,name=EXCLUDED.name,status=EXCLUDED.status,email_verified=EXCLUDED.email_verified,synced_at=now(),updated_at=now() RETURNING *`,
  );
  if (profile.status !== "active") fail(403, "inactive_user");
  return u!;
}
