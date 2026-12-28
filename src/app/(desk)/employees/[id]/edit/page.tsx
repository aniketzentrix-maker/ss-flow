import { EditEmployeeForm, type EmployeeEditValues } from "@/components/employee-actions";
import { RecordPage } from "@/components/erp/module-pages";
import { requirePage } from "@/lib/access";
import { getEmployee, listAllEmployeesForReporting } from "@/lib/queries";
import {
  ensureEmployeeJobRoles,
  isEmployeeJobRoleCode,
} from "@/lib/rbac/employee-job-roles";
import { notFound } from "next/navigation";

export default async function EditEmployeePage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePage("employee.manage");
  const { id } = await params;
  const [employee, allEmployees, jobRoles] = await Promise.all([
    getEmployee(id, session.plantIds),
    listAllEmployeesForReporting(),
    ensureEmployeeJobRoles(),
  ]);
  if (!employee) notFound();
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
    jobRoles.find((role) => isEmployeeJobRoleCode(role.code) && role.code === "manager");

  const values: EmployeeEditValues = {
    id: employee.id,
    name: employee.name,
    code: employee.code,
    phone,
    email,
    employmentStatus: employee.employmentStatus ?? "active",
    jobRoleId: matchedJobRole?.id ?? jobRoles[0]?.id ?? "",
    roleIds: employee.user?.userRoles.map((link) => link.roleId) ?? [],
    supervisorId: employee.supervisorId ?? "",
    reportIds: allEmployees.filter((row) => row.supervisorId === employee.id).map((row) => row.id),
  };

  return (
    <RecordPage title="Edit employee" backHref={`/employees/${id}`} backLabel="Back to employee">
      <EditEmployeeForm
        employee={values}
        jobRoles={jobRoles}
        reportCandidates={reportCandidates}
        redirectTo={`/employees/${id}`}
      />
    </RecordPage>
  );
}
