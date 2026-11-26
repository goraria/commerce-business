import type { H3Event } from "nitro/h3";
export interface Actor {
  id: string;
  subject: string;
  application: "marketplace" | "restaurant";
  sessionKey?: string;
  expiresAt?: number;
}
export interface AppEvent extends H3Event {
  context: H3Event["context"] & { actor?: Actor; machine?: string };
}
