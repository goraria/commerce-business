// Public DTOs contain no supplier/customer credentials or private merchant data.
export function majorAmount(value: number, currency: string) {
  return value / (["VND", "JPY", "KRW"].includes(currency) ? 1 : 100);
}
export function productCard(r: Record<string, any>) {
  return {
    id: r.id,
    slug: r.slug ?? r.id,
    title: r.title,
    description: r.description,
    kind: r.kind,
    brandName: null,
    listingId: r.id,
    listingVariantId: r.variant_id,
    price: majorAmount(Number(r.price_minor), r.currency),
    compareAtPrice: null,
    currency: r.currency,
    storeId: r.store_id,
    storeName: r.store_name,
    storeSlug: r.store_id,
    mediaId: r.media_asset_ids?.[0] ?? null,
    mediaAlt: r.title,
    publishedAt: r.created_at,
  };
}
export function addressCard(r: Record<string, any>) {
  return {
    id: r.id,
    label: null,
    recipientName: r.recipient,
    phone: r.phone,
    line1: r.line1,
    line2: null,
    ward: null,
    district: null,
    province: r.city,
    postalCode: r.postal_code,
    countryCode: r.country,
    isDefaultShipping: r.is_default,
    isDefaultBilling: r.is_default,
  };
}
export function orderCard(r: Record<string, any>) {
  return {
    id: r.id,
    orderNumber: r.id,
    status: r.status,
    paymentStatus: r.payment_status,
    currency: r.currency,
    merchandiseSubtotal: majorAmount(Number(r.subtotal_minor ?? 0), r.currency),
    grandTotal: majorAmount(Number(r.total_minor), r.currency),
    version: r.version,
    createdAt: r.created_at,
    placedAt: r.created_at,
  };
}
