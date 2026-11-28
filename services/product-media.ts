import { fail } from "@/lib/errors"
import { type Actor } from "@/utils/interface"
import { type z } from "@gorth-com/structure/cores/zod"
import { getServiceOrigin } from "@/modules/structure/sso-directory"
import { type productDraftInput } from "@/schemas/product-draft"
import { nodeEnv } from "@/utils/environment"

export async function rawVerifyProductImages(
  a: Actor,
  p: Pick<z.infer<typeof productDraftInput>, "id" | "mediaAssetIds">,
  token: string,
) {
  if (!p.mediaAssetIds.length) return;
  const mediaUrl = await getServiceOrigin("media");
  const u = new URL(mediaUrl);
  if (
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    u.pathname !== "/" ||
    (u.protocol !== "https:" &&
      (nodeEnv === "production" ||
        u.protocol !== "http:" ||
        !["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)))
  )
    fail(503, "invalid_media_configuration");
  const url = new URL("/media/asset", u);
  url.search = new URLSearchParams({
    owner: "me",
    resourceType: a.application + "-product",
    resourceId: p.id,
    type: "image",
    status: "ready",
    visibility: "public",
    limit: "24",
  }).toString();
  let result: Response;
  try {
    result = await fetch(url, {
      headers: { Authorization: "Bearer " + token },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    fail(503, "media_unavailable");
  }
  if (!result.ok) fail(403, "media_verification_failed");
  const payload = (await result.json()) as { data?: Array<{ id: string }> },
    ids = new Set(payload.data?.map((x) => x.id) ?? []);
  if (p.mediaAssetIds.some((id) => !ids.has(id)))
    fail(422, "invalid_product_image");
}
