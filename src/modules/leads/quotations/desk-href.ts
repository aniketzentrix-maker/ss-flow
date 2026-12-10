/** Deep link that opens the lead Quotations dialog on a specific draft. */
export function quotationDeskHref(leadId: string, quotationId?: string | null) {
  const params = new URLSearchParams();
  if (quotationId?.trim()) params.set("quotation", quotationId.trim());
  else params.set("open", "quotations");
  return `/leads/${leadId}?${params.toString()}`;
}
