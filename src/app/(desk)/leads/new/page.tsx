import { LeadCreateForm } from "@/components/leads/lead-create-form";
import { DeskFormPage } from "@/components/desk";
import { requirePage } from "@/lib/access";
import { listEmployees, listLeadFormCustomers, listUoms } from "@/lib/queries";
import { leadProductCatalog } from "@/modules/leads/queries";
import { getLeadDraft, listMyLeadDrafts } from "@/modules/leads/draft-commands";

export default async function NewLeadPage({
  searchParams,
}: {
  searchParams: Promise<{ draftId?: string }>;
}) {
  const session = await requirePage("lead.manage");
  const params = await searchParams;
  const draftId = params.draftId?.trim() || undefined;

  const [customers, employees, catalog, uoms, myDrafts, resumed] = await Promise.all([
    listLeadFormCustomers(session.plantIds),
    listEmployees(session.plantIds),
    leadProductCatalog(session.plantIds),
    listUoms(session.plantIds),
    // Draft recovery is optional — never block New Lead if listing fails (stale client / schema drift).
    listMyLeadDrafts(session).catch(() => []),
    draftId
      ? getLeadDraft(session, draftId).catch(() => null)
      : Promise.resolve(null),
  ]);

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
        customers={customers}
        employees={employees.map((employee) => ({ id: employee.id, name: employee.name }))}
        defaultAssigneeId={session.employeeId ?? ""}
        products={catalog.products}
        categories={catalog.categories.map((row) => ({
          id: row.id,
          name: row.name,
          code: row.code,
        }))}
        uoms={uoms}
        // Anyone on this page already has lead.manage — allow adding grade/thickness/etc. without plant.manage.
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
