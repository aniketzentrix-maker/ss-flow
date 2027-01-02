import { leadScope } from "@/modules/leads/access";
import Link from "next/link";
import { prisma } from "@/db";
import { PageHeader, EmptyState } from "@/components/ui";
import { StatusBadge } from "@/components/status-badge";
import { labelFor, money } from "@/lib/format";
import { requirePage } from "@/lib/access";

export default async function InventoryQuotesPage() {
  const session = await requirePage("lead.view");
  const quotes = await prisma.quotation.findMany({ where: { plantId: { in: session.plantIds }, lead: { ...leadScope(session), deletedAt: null } }, include: { lead: { include: { customer: true } } }, orderBy: [{ createdAt: "desc" }, { version: "desc" }], take: 200 });
  return <div className="space-y-5"><PageHeader title="Quotes" detail="Existing lead quotations, revisions, approvals and customer documents." />
    {quotes.length ? <div className="overflow-hidden rounded-xl border border-border bg-card"><table className="w-full text-left text-sm"><thead className="bg-muted/20"><tr><th className="p-3">Quote</th><th className="p-3">Customer / lead</th><th className="p-3">Version</th><th className="p-3">Valid until</th><th className="p-3">Total</th><th className="p-3">Status</th></tr></thead><tbody>{quotes.map((quote) => <tr className="border-t border-border" key={quote.id}><td className="p-3"><Link className="font-medium text-accent hover:underline" href={`/leads/${quote.leadId}`}>{quote.quotationNumber}</Link></td><td className="p-3">{quote.lead.customer?.name ?? quote.lead.companyName ?? quote.lead.customerName}</td><td className="p-3">v{quote.version}</td><td className="p-3">{quote.validUntil.toLocaleDateString()}</td><td className="p-3">{money(quote.total)}</td><td className="p-3"><StatusBadge label={labelFor(quote.status)} tone={quote.status === "APPROVED" || quote.status === "SENT" ? "success" : "neutral"} /></td></tr>)}</tbody></table></div> : <EmptyState title="No quotes found" detail="Quotes created from leads appear here. Create and manage quotes from the lead record." />}
  </div>;
}
