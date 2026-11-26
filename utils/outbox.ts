export function eventCapability(type: string) {
  if (/^commerce\.(order|return|payment)\./.test(type)) return "order";
  if (type.startsWith("commerce.fulfillment.")) return "fulfillment";
  if (/^commerce\.(inventory|warehouse)\./.test(type)) return "inventory";
  if (/^commerce\.(tax|promotion)\./.test(type)) return "finance";
  if (type.startsWith("commerce.purchase.")) return "procurement";
  if (type.startsWith("commerce.loyalty.")) return "loyalty";
  return "catalog";
}

export function discoveryProduct(eventId: string, product: {
  id: string; title: string; description: string; status: string; version: number;
  merchant_id: string; merchant_status: string; kind: string;
}) {
  const event = { id: eventId, resourceType: "product", resourceId: product.id, revision: product.version };
  if (product.status !== "active" || product.merchant_status !== "active")
    return { ...event, operation: "delete" };
  return { ...event, operation: "upsert", document: {
    title: product.title.slice(0, 500), content: product.description.slice(0, 50_000), visibility: "public",
    metadata: { merchantId: product.merchant_id, kind: product.kind },
  } };
}
