import { Suspense } from "react";
import { LeadCreateForm } from "@/components/leads/lead-create-form";
import { DeskFormPage } from "@/components/desk";
import { requirePage } from "@/lib/access";
import type { SessionUser } from "@/lib/auth/session";
import { listLeadFormCustomers, listLeadFormEmployees, listUoms } from "@/lib/queries";
import { leadProductCatalog } from "@/modules/leads/queries";
import { getLeadDraft, listMyLeadDrafts } from "@/modules/leads/draft-commands";

function measureLeadLoad(stage: string) {
  if (process.env.NODE_ENV !== "development" && process.env.LEAD_NEW_PERF !== "1") return;
  const start = performance.now();
  return (detail = "") => console.info(`[perf] /leads/new ${stage}=${Math.round(performance.now() - start)}ms${detail}`);
}

function NewLeadFormFallback() {
  return (
    <div
      aria-label="Loading new lead form"
      aria-busy="true"
      className="animate-pulse space-y-3"
    >
      <div className="h-12 rounded-[14px] border border-[var(--detail-border)] bg-[var(--surface)]" />
      <div className="h-64 rounded-[14px] border border-[var(--detail-border)] bg-[var(--surface)]" />
      <div className="h-14 rounded-[14px] border border-[var(--detail-border)] bg-[var(--surface)]" />
    </div>
  );
}

async function NewLeadFormReady({
  session,
  draftId,
}: {
  session: SessionUser;
  draftId?: string;
}) {
  const finishLoading = measureLeadLoad("data");
  const [customers, employees, catalog, uoms, myDrafts, resumed] = await Promise.all([
    listLeadFormCustomers(session.plantIds),
    listLeadFormEmployees(session.plantIds),
    leadProductCatalog(session.plantIds),
    listUoms(session.plantIds),
    listMyLeadDrafts(session).catch(() => []),
    draftId
      ? getLeadDraft(session, draftId).catch(() => null)
      : Promise.resolve(null),
  ]);

  finishLoading?.(` products=${catalog.products.length} customers=${customers.length} employees=${employees.length}`);

  if (draftId && !resumed?.isOwner) {
    return (
      <DeskFormPage title="Draft unavailable" detail="This draft could not be opened. Check your drafts and try again." backHref="/leads">
        <p role="alert">Only your active drafts can be resumed.</p>
      </DeskFormPage>
    );
  }

  const snapshot =
    resumed?.formSnapshot && typeof resumed.formSnapshot === "object"
      ? (resumed.formSnapshot as Record<string, unknown>)
      : null;

  return (
    <DeskFormPage
      title={resumed ? `Resume draft ${resumed.leadNumber}` : "Create lead"}
      compact
      backHref="/leads"
      boxed={false}
      wide
    >
      <LeadCreateForm
        key={resumed?.id ?? "new"}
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

export default async function NewLeadPage({
  searchParams,
}: {
  searchParams: Promise<{ draftId?: string }>;
}) {
  const finishAuth = measureLeadLoad("auth");
  const session = await requirePage("lead.manage");
  const params = await searchParams;
  const draftId = params.draftId?.trim() || undefined;

  finishAuth?.();

  return (
    <Suspense fallback={<NewLeadFormFallback />}>
      <NewLeadFormReady session={session} draftId={draftId} />
    </Suspense>
  );
}
