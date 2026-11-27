export const applicationNamespaces = ["marketplace", "restaurant"] as const;

export type Application = (typeof applicationNamespaces)[number];
