import type { AppEvent, Actor } from "@/types/auth";
import { uuid, pageInput } from "@/schemas/commerce";
import { fail } from "@/lib/errors";
export function actor(e: AppEvent): Actor {
  if (!e.context.actor) fail(401, "unauthorized");
  return e.context.actor;
}
export function param(e: AppEvent, name = "id") {
  return uuid.parse(e.context.params?.[name]);
}
export function page(e: AppEvent) {
  return pageInput.parse(Object.fromEntries(new URL(e.req.url).searchParams));
}
export async function body(e: AppEvent) {
  try {
    return await e.req.json();
  } catch {
    fail(422, "invalid_json");
  }
}
