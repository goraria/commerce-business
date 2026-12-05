export const businessKinds = ["retail", "restaurant", "hospitality"] as const;
export type BusinessKind = (typeof businessKinds)[number];
