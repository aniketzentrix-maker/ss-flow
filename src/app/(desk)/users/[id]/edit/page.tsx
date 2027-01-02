import { DeskFormPage } from "@/components/desk";
import { UserCreateForm } from "@/components/user-create-form";
import { requirePage } from "@/lib/access";
import {
  listAllEmployeesForReporting,
  listDepartments,
  listShifts,
  plantSetup,
} from "@/lib/queries";
import { listActiveDesignations } from "@/modules/rbac/designations";
import { listAssignableRoles, listGrantablePermissions } from "@/modules/rbac/roles";
import { directoryEntry, type DirectoryRoute } from "../entry";

export default async function UserEditPage(route: DirectoryRoute) {
  const session = await requirePage("user.manage");
  const { id, user, contact } = await directoryEntry(route, session);
  if (contact) {
    const { role, name, phone, email, addressLine } = contact;
    return (
      <DeskFormPage title={"Edit " + role} backHref="/users" backLabel="Back to users">
        <UserCreateForm contact={{ id, role }}
          options={{ departments: [], shifts: [], plants: [], defaultPlantIds: [] }}
          initial={{ name, roleCode: role, phone, email, addressLine }} />
      </DeskFormPage>
    );
  }
  const [departments, designations, shifts, setup, employees, permissions, roles] = await Promise.all([
    listDepartments(session.plantIds),
    listActiveDesignations(session.plantIds),
    listShifts(session.plantIds),
    plantSetup(session.plantIds),
    listAllEmployeesForReporting(),
    listGrantablePermissions(session),
    listAssignableRoles(session, { customOnly: true }),
  ]);

  const roleCodes = user.userRoles.map((link) => link.role.code);
  const accountType = user.supplierId || roleCodes.includes("supplier") ? "supplier" : "employee";
  const emp = user.employee;
  const managers = employees
    .filter((row) => row.id !== emp?.id)
    .map((row) => ({
      id: row.id,
      name: row.active ? row.name : `${row.name} (inactive)`,
      code: row.code,
      designation: row.designationRecord?.name ?? row.designation,
    }));

  return (
    <DeskFormPage title="Edit user" backHref={`/users/${id}`} backLabel="Back to user">
      <UserCreateForm
        userId={id}
        initial={{
          email: user.email,
          name: user.name,
          phone: user.phone?.trim() || emp?.phone?.trim() || "",
          roleCode: accountType,
          employeeCode: emp?.code ?? "",
          designationId: "",
          newDesignation: emp?.designation ?? "",
          departmentId: emp?.departmentId ?? "",
          shiftId: emp?.shiftId ?? "",
          supervisorId: emp?.supervisorId ?? "",
          password: "",
          addressLine: user.supplier?.contact ?? "",
          permissionCodes: user.userPermissions.map((row) => row.permission.code),
          assignedRoleId: user.userRoles.find((link) => !link.role.isSystem)?.roleId ?? "",
        }}
        options={{
          departments: departments.map((d) => ({ id: d.id, name: d.name })),
          designations,
          shifts: shifts.map((s) => ({ id: s.id, name: s.name })),
          plants: setup.plants.map((p) => ({ id: p.id, name: p.name, code: p.code })),
          defaultPlantIds: session.plantIds.slice(0, 1),
          managers,
          permissions,
          roles,
        }}
      />
    </DeskFormPage>
  );
}
