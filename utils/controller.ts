import type { Event } from "@/modules/utils/interface";
import type { Actor } from "@/utils/interface";
import { uuid, pageInput, scopedPageInput } from "@/schemas/commerce";
import { fail } from "@/lib/errors";
export function actor(e: Event): Actor {
  const actor = e.get("actor");
  if (!actor) fail(401, "unauthorized");
  return actor;
}
export function param(e: Event, name = "id") {
  return uuid.parse(e.req.param(name));
}
export function page(e: Event) {
  return pageInput.parse(Object.fromEntries(new URL(e.req.url).searchParams));
}
export function scopedPage(e: Event) {
  return scopedPageInput.parse(Object.fromEntries(new URL(e.req.url).searchParams));
}
export async function body(e: Event) {
  try {
    return await e.req.json();
  } catch {
    fail(422, "invalid_json");
  }
}
