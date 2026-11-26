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
