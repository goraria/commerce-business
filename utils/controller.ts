import type { ApiContext, Actor } from "@/types/auth";
import { uuid, pageInput, scopedPageInput } from "@/schemas/commerce";
import { fail } from "@/lib/errors";
export function actor(e: ApiContext): Actor {
  const actor = e.get("actor");
  if (!actor) fail(401, "unauthorized");
  return actor;
}
export function param(e: ApiContext, name = "id") {
  return uuid.parse(e.req.param(name));
}
export function page(e: ApiContext) {
  return pageInput.parse(Object.fromEntries(new URL(e.req.url).searchParams));
}
export function scopedPage(e: ApiContext) {
  return scopedPageInput.parse(Object.fromEntries(new URL(e.req.url).searchParams));
}
export async function body(e: ApiContext) {
  try {
    return await e.req.json();
  } catch {
    fail(422, "invalid_json");
  }
}
