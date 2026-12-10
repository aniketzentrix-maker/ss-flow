import { EmployeeForm } from "@/components/forms";
import { DeskFormPage } from "@/components/desk";
import { requirePage } from "@/lib/access";
import { listAllEmployeesForReporting } from "@/lib/queries";
import { ensureEmployeeJobRoles } from "@/lib/rbac/employee-job-roles";

/**
 * Employee creation — Employee APIs + Employee model only.
 * Role dropdown drives login permissions (Manager / Accountant / CRM / Laser Designer).
 */
export default async function NewEmployeePage() {
  await requirePage("employee.manage");
  const [jobRoles, employees] = await Promise.all([
    ensureEmployeeJobRoles(),
    listAllEmployeesForReporting(),
  ]);
  const supervisors = employees.map((row) => ({
    id: row.id,
    name: row.active ? row.name : `${row.name} (inactive)`,
    code: row.code,
    designation: row.designationRecord?.name ?? row.designation,
  }));

  return (
    <DeskFormPage title="Create employee" backHref="/employees" backLabel="Back to employees">
      <p className="mb-4 text-sm text-muted">
        Creates an employee record via Employee APIs. Choose one role — permissions come from that role.
        Optional login creates a linked user account for sign-in only.
      </p>
      <EmployeeForm jobRoles={jobRoles} supervisors={supervisors} redirectTo="/employees" />
    </DeskFormPage>
  );
}
