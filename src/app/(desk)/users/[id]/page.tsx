import Link from "next/link";
import { Pencil } from "lucide-react";
import { DeskPageLabel, DeskSecondaryCta } from "@/components/desk";
import { FieldGrid, SectionCard } from "@/components/detail";
import { PageHeader } from "@/components/ui";
import { requirePage } from "@/lib/access";
import { when } from "@/lib/format";
import { ROLE_LABELS } from "@/lib/permissions";
import { directoryEntry, type DirectoryRoute } from "./entry";

export default async function UserDetailPage(route: DirectoryRoute) {
  const session = await requirePage("user.manage");
  const { id, contact, user } = await directoryEntry(route, session.plantIds);
  const employee = user?.employee;
  const name = contact?.name ?? user?.name ?? "";
  const phone = contact?.phone || user?.phone?.trim() || employee?.phone?.trim();
  const email = contact?.email || user?.email;
  const address = contact?.addressLine || user?.supplier?.contact || user?.customer?.address;
  const roles = contact ? ROLE_LABELS[contact.role] ?? contact.role
    : user?.userRoles.map(link => ROLE_LABELS[link.role.code] ?? link.role.name).join(", ");
  const editHref = "/users/" + id + "/edit" + (contact ? "?contact=" + contact.role : "");
  const createdAt = contact?.createdAt ?? user?.createdAt;

  return (
    <div className="mx-auto w-full max-w-[min(100%,1680px)] space-y-4 break-words rounded-xl bg-[var(--detail-bg)] p-3 sm:p-5">
      <DeskPageLabel label={name} />
      <PageHeader title={name} detail={roles}
        action={<DeskSecondaryCta href={editHref} icon={Pencil}>Edit {contact?.role ?? "user"}</DeskSecondaryCta>} />
      <SectionCard title="Contact details">
        <FieldGrid fields={[
          { label: "Name", value: name },
          { label: "Role", value: roles },
          { label: "Phone", value: phone && <a className="hover:underline" href={"tel:" + phone}>{phone}</a> },
          { label: "Email", value: email && <a className="hover:underline" href={"mailto:" + email}>{email}</a> },
          { label: "Address", value: address },
          { label: "Contact person", value: contact?.contactPerson },
        ].filter(field => field.value)} />
      </SectionCard>
      <SectionCard title={contact ? (contact.role === "supplier" ? "Supplier details" : "Customer details") : "Account details"}>
        <FieldGrid fields={[
          { label: "Supplier code", value: contact?.role === "supplier" ? contact.code : user?.supplier?.code },
          { label: "Customer code", value: contact?.role === "customer" ? contact.code : user?.customer?.code },
          { label: "Customer type", value: contact?.customerType },
          { label: "Plants", value: user?.plantAccess.map(row => row.plant.name).join(", ") },
          { label: "Created", value: createdAt && when(createdAt) },
          { label: "Updated", value: user && when(user.updatedAt) },
        ].filter(field => field.value)} />
      </SectionCard>
      {employee && (
        <SectionCard title="Employee details">
          <FieldGrid fields={[
            { label: "Employee ID", value: <Link className="text-accent hover:underline" href={"/employees/" + employee.id}>{employee.code}</Link> },
            { label: "Designation", value: employee.designation },
            { label: "Department", value: employee.department?.name },
            { label: "Shift", value: employee.shift?.name },
            { label: "Reporting to", value: employee.supervisor?.name },
          ].filter(field => field.value)} />
        </SectionCard>
      )}
    </div>
  );
}
