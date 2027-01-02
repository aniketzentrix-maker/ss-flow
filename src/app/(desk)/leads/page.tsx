import { prisma } from "@/db";
import { LeadCheckbox, LeadSelection, SaveLead } from "@/components/leads/lead-view-tools";
import { LeadBoard } from "@/components/leads/lead-board";
import { manualLeadStatusOptions, leadPriorityLabel } from "@/modules/leads/status";
import { LeadToolbar } from "@/components/leads/lead-toolbar";
import type { DataTableColumn } from "@/components/desk/data-table";
import { Suspense } from "react";
import Link from "next/link";
import { CalendarClock, CircleCheck, ClockAlert, Layers, Plus } from "lucide-react";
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
    saved?: string;
    open?: string;
    due?: string;
    overdue?: string;
    unconfirmed?: string;
    stale?: string;
    page?: string;
    tab?: string;
    sort?: string;
    hide?: string;
    layout?: string;
    priority?: string;
    owner?: string;
    today?: string;
    size?: string;
  }>;
}) {
  const session = await requirePage("lead.view");
  const plantIds = await plantIdsForSession(session);
  const params = await searchParams;
  const page = Math.min(1000000, Math.max(1, Math.floor(Number(params.page)) || 1));
  const pageSize = [10, 20, 25, 50].includes(Number(params.size)) ? Number(params.size) : 20;
  const sorts = ["customerName", "nextFollowUpAt", "leadNumber", "requiredDeliveryDate", "promisedDeliveryDate"] as const;
  const sort = sorts.find(key => key === params.sort) ?? "createdAt";
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" }).format(new Date());
  const hidden = new Set(String(params.hide ?? "").split(","));
  function pageHref(number: number) {
    const query = new URLSearchParams(params);
    query.set("page", String(number));
    return `/leads?${query}`;
  }
  const canManage = session.permissions.has("lead.manage");
  const activeTab: LeadListTab =
    canManage && params.tab === "discarded" ? "discarded" : "all";
  const showDiscardedTab = activeTab === "discarded";

  const [stats, list, employees, drafts, discardedDrafts, savedViews] = await Promise.all([
    leadDashboardStats(plantIds, session),
    showDiscardedTab
      ? Promise.resolve({ rows: [] as LeadRow[], total: 0, page: 1, pageSize: 20 })
      : listLeads(session, {
          plantIds,
          session,
          q: params.q,
          status: params.status,
          source: params.source,
          assigneeId: params.owner === "me" ? session.employeeId ?? "00000000-0000-0000-0000-000000000000" : params.assigneeId,
          unassigned: params.owner === "none",
          createdSince: params.today === "1" ? new Date(today + "T00:00:00+05:30") : undefined,
          priority: params.priority,
          sort,
          dir: params.sort === "oldest" ? "asc" : undefined,
          pageSize,
          savedById: params.saved === "1" ? session.userId : undefined,
          open: params.open === "1",
          dueToday: params.due === "1",
          overdueFollowUp: params.overdue === "1",
          unconfirmedPromised: params.unconfirmed === "1",
          stale: params.stale === "1",
          page,
        }),
    listEmployees(plantIds),
    canManage && !showDiscardedTab ? listMyLeadDrafts(session).catch(() => []) : Promise.resolve([]),
    canManage ? listMyDiscardedLeadDrafts(session, showDiscardedTab ? page : 1, {}) : Promise.resolve({ total: 0, rows: [], pageSize: 20 }),
    prisma.leadView.findMany({
      where: { userId: session.userId, plantId: { in: plantIds } },
      select: { id: true, name: true, query: true },
      orderBy: { nameKey: "asc" },
    }),
  ]);

  const saved = new Set(list.rows.length ? (await prisma.savedLead.findMany({
    where: { userId: session.userId, leadId: { in: list.rows.map(row => row.id) } },
    select: { leadId: true },
  })).map(row => row.leadId) : []);
  const metrics = [
    { name: "Open leads", value: stats.open, query: "open=1", icon: Layers, color: "bg-blue-50 text-blue-700" },
    { name: "Follow-ups today", value: stats.due, query: "due=1", icon: CalendarClock, color: "bg-amber-50 text-amber-700" },
    { name: "Overdue follow-ups", value: stats.overdue, query: "overdue=1", icon: ClockAlert, color: "bg-rose-50 text-rose-700" },
    { name: "Converted", value: stats.converted, query: "status=CONVERTED", icon: CircleCheck, color: "bg-emerald-50 text-emerald-700" },
  ];
  const selectionRows = list.rows.map(row => ({
    id: row.id, number: row.leadNumber, plantId: row.plantId,
    version: row.updatedAt.toISOString(), status: row.status,
  }));
  return (
    <DeskListShell
      title="Leads"
      compact
      action={
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/leads/work-queue" className="btn-secondary">My Follow-ups</Link>
          {!session.transfersOnly && <Link
            href="/leads/reports"
            className="rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium hover:bg-muted/40"
          >
            Reports
          </Link>}
          {canManage ? (
            <DeskPrimaryCta href="/leads/new" icon={Plus}>
              Create lead
            </DeskPrimaryCta>
          ) : null}
        </div>
      }
    >
      <section aria-label="Lead totals for this plant" className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        {metrics.map(({ name, value, query, icon: Icon, color }) => (
          <Link key={query} href={"/leads?" + query + (params.layout === "board" ? "&layout=board" : "")}
            className="flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2.5 hover:border-accent sm:gap-3">
            <span className={"hidden rounded-lg p-2 sm:inline-flex " + color}><Icon size={19} /></span>
            <span className="flex flex-1 flex-wrap items-center justify-between gap-x-2"><span className="text-xs font-medium text-muted">{name}</span>
              <strong className="text-xl tabular-nums">{value}</strong></span>
          </Link>
        ))}
      </section>

      {canManage ? (
        <LeadListTabs active={activeTab} discardedCount={discardedDrafts.total} />
      ) : null}

      {showDiscardedTab ? (
        <>
          <LeadDiscardedDraftList drafts={discardedDrafts.rows} />
          {page > 1 && <Link href={pageHref(page - 1)}>Previous</Link>}{" "}
          {page * discardedDrafts.pageSize < discardedDrafts.total && <Link href={pageHref(page + 1)}>Next</Link>}
        </>
      ) : (
        <>
          <FilterLayout
            toolbar={<LeadToolbar savedViews={savedViews} userId={session.userId} total={list.total} />}
            filter={
              <Suspense fallback={null}>
                <LeadListFilters
                  employees={employees.map((employee) => ({ id: employee.id, name: employee.name }))}
                />
              </Suspense>
            }
          >

          {canManage ? <LeadDraftRecoveryBanner drafts={drafts} /> : null}

          <LeadSelection
            key={JSON.stringify(selectionRows)}
            rows={selectionRows}
            employees={canManage ? employees.map(({ id, name, plantId }) => ({ id, name, plantId })) : undefined}
          >
            {params.layout === "board" && list.rows.length ? (
              <LeadBoard cards={list.rows.map(row => ({
                id: row.id,
                number: row.leadNumber,
                customer: row.customerName,
                company: row.companyName,
                priority: leadPriorityLabel(row.priority),
                saved: saved.has(row.id),
                owner: row.assignee?.name || "Unassigned",
                status: row.status,
                followUp: row.nextFollowUpAt ? when(row.nextFollowUpAt) : "",
                overdue: isFollowUpOverdue(row.status, row.nextFollowUpAt),
                targets: canManage && !row.salesOrderId ? manualLeadStatusOptions(row.status, row.orderType) : [],
              }))} />
            ) : (
              <DataTable<LeadRow>
                columns={([
                  {
                    id: "number",
                    header: "Lead #",
                    cell: (row) => (
                      <span className="inline-flex items-center gap-2">
                        <LeadCheckbox id={row.id} number={row.leadNumber} />
                        {!["DRAFT", "DISCARDED"].includes(row.status) &&
                          <SaveLead id={row.id} number={row.leadNumber} saved={saved.has(row.id)} />}
                        {row.leadNumber}
                      </span>
                    ),
                  },
                  { id: "customer", header: "Customer", cell: (row) => (
                    <div className="min-w-32">
                      <span className="font-medium text-accent">{row.customerName}</span>
                      {row.companyName && row.companyName !== row.customerName && <p className="text-xs text-muted">{row.companyName}</p>}
                    </div>
                  ) },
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
                  { id: "priority", header: "Priority", cell: row => (
                    <span className={leadPriorityLabel(row.priority) === "High" ? "font-medium text-danger" : "text-muted"}>
                      {leadPriorityLabel(row.priority)}
                    </span>
                  ) },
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
                ] satisfies DataTableColumn<LeadRow>[]).filter(column =>
                  ["number", "customer", "status", "actions"].includes(column.id) || !hidden.has(column.id)
                )}
                rows={list.rows}
                getRowKey={(row) => row.id}
                getRowHref={(row) => `/leads/${row.id}`}
                emptyTitle="No matching leads"
              />
            )}
          </LeadSelection>

          {page > 1 || list.total > list.pageSize ? (
            <p className="text-sm text-muted">
              Page {list.page} of {Math.max(1, Math.ceil(list.total / list.pageSize))} ·{" "}
              {page > 1 ? <Link href={pageHref(page - 1)}>Previous</Link> : null}{" "}
              {page * list.pageSize < list.total ? (
                <Link href={pageHref(page + 1)}>Next</Link>
              ) : null}
            </p>
          ) : null}
          </FilterLayout>
        </>
      )}
    </DeskListShell>
  );
}
