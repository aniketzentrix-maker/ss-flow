import { RoleForm } from "@/components/rbac/role-form";
import { RecordPage } from "@/components/erp/module-pages";
import { requirePage } from "@/lib/access";
import { listPermissionCatalog } from "@/modules/rbac/roles";

export default async function NewRolePage() {
  const session = await requirePage("role.manage");
  const permissions = await listPermissionCatalog(session);
  return (
    <RecordPage title="Create role" backHref="/roles" backLabel="Back to roles">
      <RoleForm permissions={permissions} redirectTo="/roles" />
    </RecordPage>
  );
}
