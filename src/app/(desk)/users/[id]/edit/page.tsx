import { DeskFormPage } from "@/components/desk";
import { UserEditForm } from "@/components/user-edit-form";
import { requirePage } from "@/lib/access";
import {
  getDeskUser,
  listAllEmployeesForReporting,
  listDepartments,
  listShifts,
  plantSetup,
} from "@/lib/queries";
import { STAFF_LOGIN_ROLE_CODES } from "@/lib/permissions";
import { listActiveDesignations } from "@/modules/rbac/designations";
import { notFound } from "next/navigation";

export default async function UserEditPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePage("user.manage");
  const { id } = await params;
  const [user, departments, designations, shifts, setup, employees] = await Promise.all([
    getDeskUser(id, session.plantIds),
    listDepartments(session.plantIds),
    listActiveDesignations(session.plantIds),
    listShifts(session.plantIds),
    plantSetup(session.plantIds),
    listAllEmployeesForReporting(),
  ]);
  if (!user) notFound();

  const roleCodes = user.userRoles.map((link) => link.role.code);
  const staffRole =
    roleCodes.find((code) => (STAFF_LOGIN_ROLE_CODES as readonly string[]).includes(code)) ?? "operator";
  // Customer portal is temporarily disabled — legacy customer accounts edit as employee.
  let accountType: "employee" | "supplier" = "employee";
  if (user.supplierId || roleCodes.includes("supplier")) accountType = "supplier";
  else accountType = "employee";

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
      <UserEditForm
        userId={id}
        employeeCodeLocked={Boolean(emp?.code)}
        excludeEmployeeId={emp?.id}
        defaultValues={{
          email: user.email,
          name: user.name,
          phone: user.phone?.trim() || emp?.phone?.trim() || "",
          roleCode: accountType,
          staffRoleCode: staffRole,
          employeeCode: emp?.code ?? "",
          designationId: "",
          newDesignation: emp?.designation ?? "",
          departmentId: emp?.departmentId ?? "",
          shiftId: emp?.shiftId ?? "",
          supervisorId: emp?.supervisorId ?? "",
          password: "",
          addressLine: user.supplier?.contact ?? "",
        }}
        options={{
          departments: departments.map((d) => ({ id: d.id, name: d.name })),
          designations,
          shifts: shifts.map((s) => ({ id: s.id, name: s.name })),
          plants: setup.plants.map((p) => ({ id: p.id, name: p.name, code: p.code })),
          defaultPlantIds: session.plantIds.slice(0, 1),
          managers,
        }}
      />
    </DeskFormPage>
  );
}
