import { parseSpecifications } from "./parse-specifications";

export function canRemoveProduct(
  lead: { status: string; result: string | null; salesOrderId: string | null },
  items: { id: string }[], orderLines: { specs: unknown }[], itemId: string,
) {
  if (items.length < 2 || !items.some(item => item.id === itemId) ||
      ["DRAFT", "DISCARDED"].includes(lead.status)) return false;
  if (!lead.salesOrderId) {
    return lead.status !== "CONVERTED" && (lead.result ?? "PENDING").toUpperCase() === "PENDING";
  }
  // Never infer an order match from product name, SKU, price or quantity.
  const ids = new Set(items.map(item => item.id));
  return orderLines.length > 0 && orderLines.every(line => {
    const linked = parseSpecifications(line.specs).leadItemId;
    return typeof linked === "string" && ids.has(linked) && linked !== itemId;
  });
}
