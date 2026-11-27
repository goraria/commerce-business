import type { Context } from "hono";
import type { Application } from "@/utils/constant";
import type { CommerceGrant } from "@/schemas/authorization";
export interface Actor {
  id: string;
  subject: string;
  application: Application;
  grants?: readonly CommerceGrant[];
}
export interface Session {
  actor: Actor;
  machine: string;
}

export interface Binding {
  Variables: Partial<Session>
}

export type Event = Context<Binding>;
