import { EmployeeForm } from "@/components/forms";
import { DeskFormPage } from "@/components/desk";
import { requirePage } from "@/lib/access";
import { listAllEmployeesForReporting } from "@/lib/queries";
import { listAssignableRoles, listGrantablePermissions } from "@/modules/rbac/roles";
import { ensureEmployeeJobRoles } from "@/lib/rbac/employee-job-roles";

/**
 * Employee creation — Employee APIs + Employee model only.
 * Custom role labels and per-user permissions are selected independently.
 */
export default async function NewEmployeePage() {
  const session = await requirePage("employee.manage");
  await ensureEmployeeJobRoles();
  const [availableRoles, employees, permissions] = await Promise.all([
    listAssignableRoles(session),
    listAllEmployeesForReporting(),
    listGrantablePermissions(session),
  ]);
  const jobRoles = availableRoles.map(({ id, code, name }) => ({ id, code, name }));
  const supervisors = employees.map((row) => ({
    id: row.id,
    name: row.active ? row.name : `${row.name} (inactive)`,
    code: row.code,
    designation: row.designationRecord?.name ?? row.designation,
  }));

  return (
    <DeskFormPage title="Create employee" backHref="/employees" backLabel="Back to employees">
      <p className="mb-4 text-sm text-muted">
        Creates an employee record. Choose a role label and then select this account’s permissions.
        Optional login creates a linked user account for sign-in only.
      </p>
      <EmployeeForm jobRoles={jobRoles} permissions={permissions} supervisors={supervisors} redirectTo="/employees" />
    </DeskFormPage>
  );
}
