import { hasLeadControl, isRecipient } from "@/modules/leads/access";
import { catalogOptions } from "@/modules/masters/catalog-stock";
import { Suspense } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { LeadRowActions } from "@/components/leads/lead-row-actions";
import { LeadListFilters } from "@/components/leads/lead-list-filters";
import { LeadPagination } from "@/components/leads/lead-pagination";
import { redirect } from "next/navigation";
import { DataTable, DeskListShell, DeskPrimaryCta } from "@/components/desk";
import { StatusBadge } from "@/components/status-badge";
import { plantIdsForSession, requirePage } from "@/lib/access";
import { formatDate, when } from "@/lib/format";
import { LeadStaleBadge } from "@/components/leads/lead-follow-up-badges";
import { LeadDiscardedDraftList, LeadDraftRecoveryBanner } from "@/components/leads/lead-draft-recovery-banner";
import { isFollowUpOverdue, leadStaleLevel } from "@/modules/leads/follow-up";
import { leadSourceLabel, leadStatusLabel, leadStatusTone } from "@/modules/leads/status";
import { leadDashboardStats, listLeads } from "@/modules/leads/queries";
import { listMyDiscardedLeadDrafts, listMyLeadDrafts } from "@/modules/leads/draft-commands";
import { listEmployees } from "@/lib/queries";

type LeadRow = Awaited<ReturnType<typeof listLeads>>["rows"][number];

export default async function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<{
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
  const canManage = session.permissions.has("lead.manage");
  const selectedStatus = params.status || (params.tab === "discarded" ? "DISCARDED"
    : params.overdue === "1" ? "OVERDUE" : params.unconfirmed === "1" ? "UNCONFIRMED" : params.stale === "1" ? "STALE" : "");
  const discarded = canManage && selectedStatus === "DISCARDED";
  const special = ["OVERDUE", "UNCONFIRMED", "STALE"].includes(selectedStatus);

  const [stats, list, employees, drafts, discardedDrafts, products] = await Promise.all([
    leadDashboardStats(session, plantIds, params.productId),
    discarded
      ? Promise.resolve({ rows: [] as LeadRow[], total: 0, page: 1, pageSize: 20 })
      : listLeads(session, {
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

  return (
    <DeskListShell
      title="Leads"
      detail="Enquiries from the website and field visits — verify, quote, and convert to sales orders."
      action={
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
      }
    >
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs font-medium uppercase text-muted">Overdue follow-ups</p>
          <p className="mt-1 text-2xl font-semibold">{stats.overdueFollowUps}</p>
        </div>
        {Object.entries(stats.byStatus)
          .slice(0, 3)
          .map(([status, count]) => (
            <div key={status} className="rounded-xl border border-border bg-card p-4">
              <p className="text-xs font-medium uppercase text-muted">{leadStatusLabel(status)}</p>
              <p className="mt-1 text-2xl font-semibold">{String(count)}</p>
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
      {discardedDrafts ? (
        <LeadDiscardedDraftList drafts={discardedDrafts.rows} />
      ) : (
        <>
          {canManage ? <LeadDraftRecoveryBanner drafts={drafts} /> : null}

          <DataTable<LeadRow>
            columns={[
              {
                id: "number",
                header: "Lead #",
                cell: (row) => row.leadNumber,
              },
              { id: "customer", header: "Customer", cell: (row) => row.customerName },
              { id: "companyName", header: "Company Name", cell: (row) => row.companyName?.trim() || "\u2014" },
              { id: "phone", header: "Phone", cell: (row) => row.phone },
              {
                id: "status",
                header: "Status",
                cell: (row) => (
                  <span className="inline-flex flex-wrap items-center gap-1">
                    <StatusBadge label={leadStatusLabel(row.status)} tone={leadStatusTone(row.status)} />
                    <LeadStaleBadge level={leadStaleLevel(row.status, row.lastActivityAt)} />
                  </span>
                ),
              },
              { id: "source", header: "Source", cell: (row) => leadSourceLabel(row.source) },
              {
                id: "assignee",
                header: "Created by",
                cell: (row) => {
                  const name = row.createdBy?.name?.trim();
                  return (
                    <div>
                      {name?.toLowerCase() === "plant admin" ? "Admin" : name || "Unrecorded"}
                      {row.transfers.length > 0 && (
                        <p className="text-xs text-muted">Transferred to {row.transfers.map(t => t.user.name).join(", ")}</p>
                      )}
                    </div>
                  );
                },
              },
              {
                id: "followup",
                header: "Next follow-up",
                cell: (row) =>
                  row.nextFollowUpAt ? (
                    <span
                      className={
                        isFollowUpOverdue(row.status, row.nextFollowUpAt)
                          ? "font-semibold text-danger"
                          : ""
                      }
                    >
                      {when(row.nextFollowUpAt)}
                    </span>
                  ) : (
                    "—"
                  ),
              },
              {
                id: "requiredDate",
                header: "Required",
                headerClassName: "whitespace-nowrap",
                cellClassName: "whitespace-nowrap",
                cell: (row) =>
                  row.requiredDeliveryDate ? formatDate(row.requiredDeliveryDate) : "—",
              },
              {
                id: "promisedDate",
                header: "Promised",
                headerClassName: "whitespace-nowrap",
                cellClassName: "whitespace-nowrap",
                cell: (row) =>
                  row.promisedDeliveryDate ? formatDate(row.promisedDeliveryDate) : "—",
              },
              {
                id: "actions",
                header: "Actions",
                cell: (row) => (
                  <LeadRowActions id={row.id} canDelete={isRecipient(session, row) || (canManage && hasLeadControl(session, row))} />
                ),
              },
            ]}
            rows={list.rows}
            getRowKey={(row) => row.id}
            getRowHref={(row) => `/leads/${row.id}`}
            emptyTitle="No leads yet"
            emptyDetail="Website enquiries and manual leads will appear here."
          />

        </>
      )}
      <LeadPagination page={result.page} pageSize={result.pageSize} total={result.total} filters={params} />
    </DeskListShell>
  );
}
