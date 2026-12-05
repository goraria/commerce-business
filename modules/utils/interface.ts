import type { Event as HonoEvent, Binding as HonoBinding } from "@gorth-com/principle/utils/interface";
import type { Session } from "@/utils/interface";

export type Event = HonoEvent<Binding["Variables"]>;

export type Binding = HonoBinding<Partial<Session>>;
