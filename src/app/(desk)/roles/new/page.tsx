import { RoleForm } from "@/components/rbac/role-form";
import { DeskFormPage } from "@/components/desk";
import { requirePage } from "@/lib/access";

export default async function NewRolePage() {
  await requirePage("role.manage");
  return (
    <DeskFormPage title="Create role" backHref="/roles" backLabel="Back to roles">
      <RoleForm redirectTo="/roles" />
    </DeskFormPage>
  );
}
