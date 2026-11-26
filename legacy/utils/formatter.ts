export function formatRows(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "bigint") return Number(value);
  if (Array.isArray(value)) return value.map(formatRows);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [
        k,
        typeof v === "string" &&
        k.endsWith("_minor") &&
        /^\d+$/.test(v) &&
        Number.isSafeInteger(Number(v))
          ? Number(v)
          : formatRows(v),
      ]),
    );
  return value;
}
export function formatOrganizationRecord(row:Record<string,unknown>){
  const names:Record<string,string>={organization_id:"organizationId",team_id:"teamId",user_id:"userId",created_at:"createdAt",updated_at:"updatedAt",expires_at:"expiresAt",inviter_id:"inviterId",delivery_fee_minor:"deliveryFeeMinor"};
  return Object.fromEntries(Object.entries(row).map(([key,value])=>[names[key]??key,formatRows(value)]));
}
export function formatPage(
  value: unknown[],
  p: { limit: number; offset: number },
) {
  return {
    data: formatRows(value),
    pagination: {
      limit: p.limit,
      offset: p.offset,
      returned: value.length,
      hasMore: value.length === p.limit,
      nextOffset: value.length === p.limit ? p.offset + p.limit : null,
    },
  };
}
