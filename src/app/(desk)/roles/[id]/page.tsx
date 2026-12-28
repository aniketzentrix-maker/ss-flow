import { RolePermissionMatrix } from "@/components/rbac/role-permission-matrix";
import Link from "next/link";
import { RecordPage } from "@/components/erp/module-pages";
import { requirePage } from "@/lib/access";
import { getRoleDetail } from "@/modules/rbac/roles";
import { notFound } from "next/navigation";

export default async function RoleDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePage("role.manage");
  const { id } = await params;
  const role = await getRoleDetail(id);
  if (!role) notFound();
  const permissions = role.permissions.map(({ permission }) => ({
    name: permission.name, code: permission.code, module: permission.module ?? "General",
  }));
  return (
    <RecordPage title={role.name} backHref="/roles" backLabel="Back to roles">
      <div className="mb-6 flex flex-wrap gap-3 text-sm">
        <span className="rounded-full bg-muted/30 px-3 py-1">Code: {role.code}</span>
        <span className="rounded-full bg-muted/30 px-3 py-1">{role.isSystem ? "System role" : "Custom role"}</span>
        <span className="rounded-full bg-muted/30 px-3 py-1">{role.isActive ? "Active" : "Inactive"}</span>
        <span className="rounded-full bg-muted/30 px-3 py-1">{role._count.users} users</span>
        <Link href={`/roles/${role.id}/edit`} className="font-semibold text-accent">
          Edit role
        </Link>
      </div>
      {role.description ? <p className="mb-4 text-sm text-muted">{role.description}</p> : null}
      <RolePermissionMatrix permissions={permissions} value={permissions.map(p => p.code)} disabled />
    </RecordPage>
  );
}
