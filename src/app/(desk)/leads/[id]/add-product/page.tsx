import { existingLeadSession } from "@/modules/leads/lead-permission";
import { notFound, redirect } from "next/navigation";
import { LeadCreateForm } from "@/components/leads/lead-create-form";
import { DeskFormPage } from "@/components/desk";
import { requirePage } from "@/lib/access";
import { listLeadFormCustomers, listLeadFormEmployees, listUoms } from "@/lib/queries";
import { leadDetail, leadProductCatalog } from "@/modules/leads/queries";

export default async function AddLeadProductPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = existingLeadSession(await requirePage("lead.view"), "lead.manage");
  const { id } = await params;
  const lead = await leadDetail(id, session.plantIds, session, "manage");
  if (!lead) notFound();
  if (lead.status === "DRAFT") {
    redirect(`/leads/new?draftId=${encodeURIComponent(lead.id)}`);
  }

  const canAddItems =
    (lead.result ?? "PENDING").toUpperCase() === "PENDING" &&
    lead.status !== "CONVERTED" &&
    !lead.salesOrder;

  if (!canAddItems) {
    redirect(`/leads/${lead.id}`);
  }

  const [customers, employees, catalog, uoms] = await Promise.all([
    listLeadFormCustomers(session.plantIds),
    listLeadFormEmployees(session.plantIds),
    leadProductCatalog(session.plantIds),
    listUoms(session.plantIds),
  ]);

  const customerHint =
    lead.companyName?.trim() ||
    lead.contactPerson?.trim() ||
    lead.customerName?.trim() ||
    lead.customer?.name?.trim() ||
    undefined;

  return (
    <DeskFormPage
      title={`Add products · ${lead.leadNumber}`}
      detail="Add a different product to this lead. Customer stays the same."
      backHref={`/leads/${lead.id}`}
      boxed={false}
      wide
    >
      <LeadCreateForm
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
        appendToLeadId={lead.id}
        appendLeadNumber={lead.leadNumber}
        appendCustomerHint={customerHint}
        autosaveUserHint={session.userId}
      />
    </DeskFormPage>
  );
}
