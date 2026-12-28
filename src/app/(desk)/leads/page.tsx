import { hasLeadControl, isRecipient } from "@/modules/leads/access";
import { catalogOptions } from "@/modules/masters/catalog-stock";
import { Suspense } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { LeadWorkspace } from "@/components/leads/lead-workspace";
import { PageToolbar } from "@/components/erp";
import { pipelineTargets, leadPageOptions } from "@/components/leads/pipeline";
import { LeadListFilters } from "@/components/leads/lead-list-filters";
import { LeadPagination } from "@/components/leads/lead-pagination";
import { redirect } from "next/navigation";
import { DeskPrimaryCta } from "@/components/desk";
import { plantIdsForSession, requirePage } from "@/lib/access";
import { formatDate, when } from "@/lib/format";
import { LeadDiscardedDraftList, LeadDraftRecoveryBanner } from "@/components/leads/lead-draft-recovery-banner";
import { isFollowUpOverdue, leadStaleLevel } from "@/modules/leads/follow-up";
import { leadStatusLabel } from "@/modules/leads/status";
import { leadDashboardStats, listLeads } from "@/modules/leads/queries";
import { listMyDiscardedLeadDrafts, listMyLeadDrafts } from "@/modules/leads/draft-commands";
import { listEmployees } from "@/lib/queries";

export default async function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<{
    view?: string;
    pageSize?: string;
    sort?: string;
    dir?: string;
    assigned?: string;
    from?: string;
    to?: string;
    q?: string;
    status?: string;
    source?: string;
    productId?: string;
    assigneeId?: string;
    overdue?: string;
    unconfirmed?: string;
    stale?: string;
    page?: string;
    tab?: string;
  }>;
}) {
  const session = await requirePage("lead.view");
  const plantIds = await plantIdsForSession(session);
  const params = await searchParams;
  const requested = Number(params.page);
  const page = Number.isInteger(requested) && requested > 0 && requested <= 1000000 ? requested : 1;
  const canManage = session.permissions.has("lead.manage") && !session.transfersOnly;
  const selectedStatus = params.status || (params.tab === "discarded" ? "DISCARDED"
    : params.overdue === "1" ? "OVERDUE" : params.unconfirmed === "1" ? "UNCONFIRMED" : params.stale === "1" ? "STALE" : "");
  const discarded = canManage && selectedStatus === "DISCARDED";
  const special = ["OVERDUE", "UNCONFIRMED", "STALE"].includes(selectedStatus);

  const [stats, list, employees, drafts, discardedDrafts, products] = await Promise.all([
    leadDashboardStats(session, plantIds, params.productId),
    discarded
      ? Promise.resolve({ rows: [], total: 0, page: 1, pageSize: 20 })
      : listLeads(session, {
          ...leadPageOptions(params),
          plantIds,
          productId: params.productId,
          q: params.q,
          status: special ? undefined : selectedStatus,
          source: params.source,
          assigneeId: params.assigneeId,
          overdueFollowUp: selectedStatus === "OVERDUE",
          unconfirmedPromised: selectedStatus === "UNCONFIRMED",
          stale: selectedStatus === "STALE",
          page,
        }),
    listEmployees(plantIds),
    canManage && !discarded ? listMyLeadDrafts(session).catch(() => []) : Promise.resolve([]),
    discarded ? listMyDiscardedLeadDrafts(session, page, params) : null,
    catalogOptions(plantIds),
  ]);

  const result = discardedDrafts ?? list;
  const last = Math.max(1, Math.ceil(result.total / result.pageSize));
  if (page > last) {
    const query = new URLSearchParams();
    for (const [name, value] of Object.entries(params)) if (value) query.set(name, value);
    query.set("page", String(last));
    redirect("/leads?" + query);
  }

  const toolbar = (
    <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/leads/reports"
            className="rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium hover:bg-muted/40"
          >
            Reports
          </Link>
          {canManage ? (
            <DeskPrimaryCta href="/leads/new" icon={Plus}>
              Create lead
            </DeskPrimaryCta>
          ) : null}
        </div>
  );
  const filters = <>
      <section className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2">
          <p className="text-xs font-medium uppercase text-muted">Overdue follow-ups</p>
          <p className="text-base font-semibold">{stats.overdueFollowUps}</p>
        </div>
        {Object.entries(stats.byStatus)
          .slice(0, 3)
          .map(([status, count]) => (
            <div key={status} className="flex items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2">
              <p className="text-xs font-medium uppercase text-muted">{leadStatusLabel(status)}</p>
              <p className="text-base font-semibold">{String(count)}</p>
            </div>
          ))}
      </section>

      <Suspense fallback={null}>
        <LeadListFilters
          products={products.map(({ productId, name }) => ({ id: productId, name }))}
          selectedStatus={selectedStatus}
          availableStatuses={Object.keys(stats.byStatus)}
          employees={employees.map(({ id, name }: { id: string; name: string }) => ({ id, name }))}
        />
      </Suspense>

  </>;
  if (discardedDrafts) return <div className="space-y-3">
    <PageToolbar title="Discarded leads">{toolbar}</PageToolbar>
    {filters}
    <LeadDiscardedDraftList drafts={discardedDrafts.rows} />
    <LeadPagination page={result.page} pageSize={result.pageSize} total={result.total} filters={params} />
  </div>;

  return <LeadWorkspace toolbar={toolbar} query={params}
    beforeRows={<>{filters}{canManage && <LeadDraftRecoveryBanner drafts={drafts} />}</>}
    pagination={{ page: list.page, pageSize: list.pageSize, total: list.total }}
    rows={list.rows.map(row => {
      const manage = isRecipient(session, row) || (canManage && hasLeadControl(session, row));
      const creator = row.createdBy?.name?.trim();
      return {
        id: row.id, number: row.leadNumber, customer: row.customerName, company: row.companyName?.trim() || "—",
        phone: row.phone, status: row.status, source: row.source, products: row._count.items,
        creator: creator?.toLowerCase() === "plant admin" ? "Admin" : creator || "Unrecorded",
        assigned: row.assignee?.name ?? "Unassigned",
        recipients: row.transfers.map(t => t.user.name).join(", "),
        created: formatDate(row.createdAt), required: row.requiredDeliveryDate ? formatDate(row.requiredDeliveryDate) : "—",
        promised: row.promisedDeliveryDate ? formatDate(row.promisedDeliveryDate) : "—",
        followUp: row.nextFollowUpAt ? when(row.nextFollowUpAt) : "—",
        overdue: isFollowUpOverdue(row.status, row.nextFollowUpAt),
        stale: leadStaleLevel(row.status, row.lastActivityAt), manage,
        targets: pipelineTargets(row, manage),
      };
    })} />;
}
