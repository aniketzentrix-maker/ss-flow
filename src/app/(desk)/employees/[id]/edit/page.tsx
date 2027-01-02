import { EditEmployeeForm, type EmployeeEditValues } from "@/components/employee-actions";
import { DeskFormPage } from "@/components/desk";
import { requirePage } from "@/lib/access";
import { getEmployee, listAllEmployeesForReporting } from "@/lib/queries";
import { listAssignableRoles, listGrantablePermissions } from "@/modules/rbac/roles";
import { ensureEmployeeJobRoles } from "@/lib/rbac/employee-job-roles";
import { notFound } from "next/navigation";

export default async function EditEmployeePage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePage("employee.manage");
  const { id } = await params;
  const employee = await getEmployee(id, session.plantIds);
  if (!employee) notFound();
  await ensureEmployeeJobRoles();
  const selectedPermissionCodes = employee.user?.userPermissions.length
    ? employee.user.userPermissions.map((row) => row.permission.code)
    : employee.user?.userRoles.flatMap((link) => link.role.permissions.map((row) => row.permission.code)) ?? [];
  const [allEmployees, jobRoles, permissions] = await Promise.all([
    listAllEmployeesForReporting(),
    listAssignableRoles(session),
    listGrantablePermissions(session, selectedPermissionCodes),
  ]);
  const email = employee.user?.email || employee.email || "";
  const phone = employee.phone?.trim() || employee.user?.phone?.trim() || "";
  const reportCandidates = allEmployees
    .filter((row) => row.id !== employee.id)
    .map((row) => ({
      id: row.id,
      name: row.active ? row.name : `${row.name} (inactive)`,
      code: row.code,
      designation: row.designationRecord?.name ?? row.designation,
      supervisorId: row.supervisorId,
    }));

  const linkedRoleCodes =
    employee.user?.userRoles.map((link) => link.role.code) ?? [];
  const matchedJobRole =
    jobRoles.find((role) => linkedRoleCodes.includes(role.code)) ??
    jobRoles.find(
      (role) =>
        role.name.toLowerCase() ===
        (employee.designationRecord?.name ?? employee.designation ?? "").toLowerCase(),
    ) ??
      jobRoles.find((role) => role.code === "manager");

  const values: EmployeeEditValues = {
    id: employee.id,
    name: employee.name,
    code: employee.code,
    phone,
    email,
    employmentStatus: employee.employmentStatus ?? "active",
    jobRoleId: matchedJobRole?.id ?? jobRoles[0]?.id ?? "",
    roleIds: employee.user?.userRoles.map((link) => link.roleId) ?? [],
    permissionCodes: selectedPermissionCodes,
    supervisorId: employee.supervisorId ?? "",
    reportIds: allEmployees.filter((row) => row.supervisorId === employee.id).map((row) => row.id),
  };

  return (
    <DeskFormPage title="Edit employee" backHref={`/employees/${id}`} backLabel="Back to employee">
      <EditEmployeeForm
        employee={values}
        jobRoles={jobRoles}
        permissions={permissions}
        reportCandidates={reportCandidates}
        redirectTo={`/employees/${id}`}
      />
    </DeskFormPage>
  );
}
