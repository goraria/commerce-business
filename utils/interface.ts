
import type { CommerceGrant } from "@/schemas/authorization";
export interface Actor {
  id: string;
  subject: string;
  application: string;
  grants?: readonly CommerceGrant[];
}
export interface Session {
  actor: Actor;
  machine: string;
}
