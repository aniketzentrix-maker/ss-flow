import Link from "next/link";
import { Pencil } from "lucide-react";
import { DeskPageLabel, DeskSecondaryCta } from "@/components/desk";
import { FieldGrid, SectionCard } from "@/components/detail";
import { RecordPage } from "@/components/erp/module-pages";
import { requirePage } from "@/lib/access";
import { when } from "@/lib/format";
import { ROLE_LABELS } from "@/lib/permissions";
import { directoryEntry, type DirectoryRoute } from "./entry";

export default async function UserDetailPage(route: DirectoryRoute) {
  const session = await requirePage("user.manage");
  const { id, contact, user } = await directoryEntry(route, session);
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
    <RecordPage title={name} detail={roles} backHref="/users" backLabel="Back to users"
      primary={<DeskSecondaryCta href={editHref} icon={Pencil}>Edit {contact?.role ?? "user"}</DeskSecondaryCta>}
      tabs={[
        { id: "details", label: "Details", content: <SectionCard title={contact ? (contact.role === "supplier" ? "Supplier details" : "Customer details") : "Account details"}>
        <FieldGrid fields={[
          { label: "Supplier code", value: contact?.role === "supplier" ? contact.code : user?.supplier?.code },
          { label: "Customer code", value: contact?.role === "customer" ? contact.code : user?.customer?.code },
          { label: "Customer type", value: contact?.customerType },
          { label: "Plants", value: user?.plantAccess.map(row => row.plant.name).join(", ") },
          { label: "Created", value: createdAt && when(createdAt) },
          { label: "Updated", value: user && when(user.updatedAt) },
        ].filter(field => field.value)} />
      </SectionCard> },
        ...(employee ? [{ id: "employee", label: "Employee", content: <SectionCard title="Employee details">
          <FieldGrid fields={[
            { label: "Employee ID", value: <Link className="text-accent hover:underline" href={"/employees/" + employee.id}>{employee.code}</Link> },
            { label: "Designation", value: employee.designation },
            { label: "Department", value: employee.department?.name },
            { label: "Shift", value: employee.shift?.name },
            { label: "Reporting to", value: employee.supervisor?.name },
          ].filter(field => field.value)} />
        </SectionCard> }] : []),
        ...(user ? [{ id: "rights", label: "Access Rights", content: <div className="space-y-4">
          <FieldGrid fields={[
            { label: "Assigned roles", value: roles || "No roles assigned" },
            { label: "Plant access", value: user.plantAccess.map(row => row.plant.name).join(", ") || "No plants assigned" },
          ]} />
          {employee && session.permissions.has("employee.manage") &&
            <Link className="font-medium text-accent hover:underline" href={"/employees/" + employee.id}>Open employee profile</Link>}
        </div> }] : []),
      ]}>
      <DeskPageLabel label={name} />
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
    </RecordPage>
  );
}
