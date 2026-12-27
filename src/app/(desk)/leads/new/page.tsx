import { hasPermission } from "@/lib/rbac/authz";
import { Suspense } from "react";
import { LeadCreateForm } from "@/components/leads/lead-create-form";
import { DeskFormPage } from "@/components/desk";
import { requirePage } from "@/lib/access";
import type { SessionUser } from "@/lib/auth/session";
import { listLeadFormCustomers, listLeadFormEmployees, listUoms } from "@/lib/queries";
import { leadProductCatalog } from "@/modules/leads/queries";
import { getLeadDraft, listMyLeadDrafts } from "@/modules/leads/draft-commands";

function NewLeadFormFallback() {
  return (
    <div
      aria-label="Loading new lead form"
      aria-busy="true"
      className="animate-pulse space-y-5"
    >
      <div className="h-40 rounded-[14px] border border-[var(--detail-border)] bg-[var(--surface)]" />
      <div className="h-64 rounded-[14px] border border-[var(--detail-border)] bg-[var(--surface)]" />
      <div className="h-52 rounded-[14px] border border-[var(--detail-border)] bg-[var(--surface)]" />
    </div>
  );
}

async function loadNewLeadData(session: SessionUser, draftId?: string) {
  const dataStart = performance.now();
  const [customers, employees, catalog, uoms, myDrafts, resumed] = await Promise.all([
    listLeadFormCustomers(session),
    listLeadFormEmployees(session.plantIds),
    leadProductCatalog(session.plantIds),
    listUoms(session.plantIds),
    listMyLeadDrafts(session).catch(() => []),
    draftId
      ? getLeadDraft(session, draftId).catch(() => null)
      : Promise.resolve(null),
  ]);

  if (process.env.NODE_ENV === "development" || process.env.LEAD_NEW_PERF === "1") {
    console.info(
      `[perf] /leads/new data=${Math.round(performance.now() - dataStart)}ms products=${catalog.products.length} customers=${customers.length} employees=${employees.length}`,
    );
  }

  return { customers, employees, catalog, uoms, myDrafts, resumed };
}

async function NewLeadFormReady({ session, draftId }: { session: SessionUser; draftId?: string }) {
  const { customers, employees, catalog, uoms, myDrafts, resumed } = await loadNewLeadData(session, draftId);
  const snapshot =
    resumed?.formSnapshot && typeof resumed.formSnapshot === "object"
      ? (resumed.formSnapshot as Record<string, unknown>)
      : null;

  return (
    <DeskFormPage
      title={resumed ? `Resume draft ${resumed.leadNumber}` : "New lead"}
      detail={
        resumed
          ? "Continuing your autosaved incomplete lead."
          : "Record a visit, call, or referral enquiry."
      }
      backHref="/leads"
      boxed={false}
      wide
    >
      <LeadCreateForm
        canDirectOrder={hasPermission(session, "lead.direct_order") && hasPermission(session, "lead.convert")}
        customers={customers}
        employees={employees}
        defaultAssigneeId={session.employeeId ?? ""}
        products={catalog.products}
        categories={catalog.categories.map((row) => ({
          id: row.id,
          name: row.name,
          code: row.code,
        }))}
        uoms={uoms}
        canManageProducts
        initialDraftId={resumed?.isOwner ? resumed.id : undefined}
        initialDraftLeadNumber={resumed?.isOwner ? resumed.leadNumber : undefined}
        initialDraftSnapshot={
          resumed?.isOwner && snapshot
            ? (snapshot as Parameters<typeof LeadCreateForm>[0]["initialDraftSnapshot"])
            : null
        }
        myDrafts={
          resumed?.isOwner
            ? myDrafts.filter((row) => row.id !== resumed.id)
            : myDrafts
        }
        autosaveUserHint={session.userId}
      />
    </DeskFormPage>
  );
}

async function loadNewLeadSession(searchParams: Promise<{ draftId?: string }>) {
  const pageStart = performance.now();
  const session = await requirePage("lead.manage");
  const params = await searchParams;
  const draftId = params.draftId?.trim() || undefined;

  if (process.env.NODE_ENV === "development" || process.env.LEAD_NEW_PERF === "1") {
    console.info(`[perf] /leads/new auth=${Math.round(performance.now() - pageStart)}ms`);
  }

  return { session, draftId };
}

export default async function NewLeadPage({ searchParams }: { searchParams: Promise<{ draftId?: string }> }) {
  const { session, draftId } = await loadNewLeadSession(searchParams);
  return (
    <Suspense fallback={<NewLeadFormFallback />}>
      <NewLeadFormReady session={session} draftId={draftId} />
    </Suspense>
  );
}
