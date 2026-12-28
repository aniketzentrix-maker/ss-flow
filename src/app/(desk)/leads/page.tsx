import { Suspense } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { LeadRowActions } from "@/components/leads/lead-row-actions";
import { LeadListFilters } from "@/components/leads/lead-list-filters";
import { LeadListTabs, type LeadListTab } from "@/components/leads/lead-list-tabs";
import { DataTable, DeskListShell, DeskPrimaryCta } from "@/components/desk";
import { FilterLayout } from "@/components/filter-layout";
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
  const page = Number(params.page ?? "1");
  const canManage = session.permissions.has("lead.manage");
  const activeTab: LeadListTab =
    canManage && params.tab === "discarded" ? "discarded" : "all";
  const showDiscardedTab = activeTab === "discarded";

  const [stats, list, employees, drafts, discardedDrafts] = await Promise.all([
    leadDashboardStats(plantIds),
    showDiscardedTab
      ? Promise.resolve({ rows: [] as LeadRow[], total: 0, page: 1, pageSize: 20 })
      : listLeads({
          plantIds,
          q: params.q,
          status: params.status,
          source: params.source,
          assigneeId: params.assigneeId,
          overdueFollowUp: params.overdue === "1",
          unconfirmedPromised: params.unconfirmed === "1",
          stale: params.stale === "1",
          page,
        }),
    listEmployees(plantIds),
    canManage && !showDiscardedTab ? listMyLeadDrafts(session).catch(() => []) : Promise.resolve([]),
    canManage ? listMyDiscardedLeadDrafts(session).catch(() => []) : Promise.resolve([]),
  ]);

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

      {canManage ? (
        <LeadListTabs active={activeTab} discardedCount={discardedDrafts.length} />
      ) : null}

      {showDiscardedTab ? (
        <LeadDiscardedDraftList drafts={discardedDrafts} />
      ) : (
        <>
          <FilterLayout
            filter={
              <Suspense fallback={null}>
                <LeadListFilters
                  employees={employees.map((employee) => ({ id: employee.id, name: employee.name }))}
                />
              </Suspense>
            }
          >

          {canManage ? <LeadDraftRecoveryBanner drafts={drafts} /> : null}

          <DataTable<LeadRow>
            columns={[
              {
                id: "number",
                header: "Lead #",
                cell: (row) => row.leadNumber,
              },
              { id: "customer", header: "Customer", cell: (row) => row.customerName },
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
                header: "Assigned",
                cell: (row) => {
                  const name = row.assignee?.name?.trim();
                  if (!name) return "—";
                  return name.toLowerCase() === "plant admin" ? "Admin" : name;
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
                  <LeadRowActions id={row.id} canDelete={canManage} />
                ),
              },
            ]}
            rows={list.rows}
            getRowKey={(row) => row.id}
            getRowHref={(row) => `/leads/${row.id}`}
            emptyTitle="No leads yet"
            emptyDetail="Website enquiries and manual leads will appear here."
          />

          {list.total > list.pageSize ? (
            <p className="text-sm text-muted">
              Page {list.page} · {list.total} total ·{" "}
              {page > 1 ? <Link href={`/leads?page=${page - 1}`}>Previous</Link> : null}{" "}
              {page * list.pageSize < list.total ? (
                <Link href={`/leads?page=${page + 1}`}>Next</Link>
              ) : null}
            </p>
          ) : null}
          </FilterLayout>
        </>
      )}
    </DeskListShell>
  );
}
