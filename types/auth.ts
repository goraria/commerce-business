import type { Context } from "hono";
import type { CommerceGrant } from "@/schemas/authorization";
export interface Actor {
  id: string;
  subject: string;
  application: "marketplace" | "restaurant";
  grants?: readonly CommerceGrant[];
}
export interface AppContext {
  actor: Actor;
  machine: string;
}

export interface ApiEnv {
  Variables: Partial<AppContext>
}

export type ApiContext = Context<ApiEnv>;
