import { EditEmployeeForm, type EmployeeEditValues } from "@/components/employee-actions";
import { DeskFormPage } from "@/components/desk";
import { requirePage } from "@/lib/access";
import { getEmployee, listDepartments, listEmployees, listShifts } from "@/lib/queries";
import { listAssignableRoles } from "@/modules/rbac/roles";
import { notFound } from "next/navigation";

export default async function EditEmployeePage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePage("employee.manage");
  const { id } = await params;
  const [employee, shifts, departments, roles, coworkers] = await Promise.all([
    getEmployee(id, session.plantIds),
    listShifts(session.plantIds),
    listDepartments(session.plantIds),
    listAssignableRoles(session),
    listEmployees(session.plantIds),
  ]);
  if (!employee) notFound();
  const email = employee.user?.email || employee.email || "";
  const phone = employee.phone?.trim() || employee.user?.phone?.trim() || "";
  const reportCandidates = coworkers
    .filter((row) => row.id !== employee.id && row.active)
    .map((row) => ({
      id: row.id,
      name: row.name,
      code: row.code,
      designation: row.designationRecord?.name ?? row.designation,
      supervisorId: row.supervisorId,
    }));
  const values: EmployeeEditValues = {
    id: employee.id,
    name: employee.name,
    code: employee.code,
    phone,
    newDesignation: employee.designationRecord?.name ?? employee.designation ?? "",
    skill: employee.skill ?? "",
    shiftId: employee.shiftId ?? "",
    departmentId: employee.departmentId ?? "",
    email,
    roleIds: employee.user?.userRoles.map((link) => link.roleId) ?? [],
    reportIds: coworkers.filter((row) => row.supervisorId === employee.id).map((row) => row.id),
  };
  const admin = session.roles.has("admin") || session.permissions.has("plant.manage");
  return (
    <DeskFormPage title="Edit employee" backHref={`/employees/${id}`} backLabel="Back to employee">
      <EditEmployeeForm
        employee={values}
        shifts={shifts.map((row) => ({ id: row.id, name: row.name }))}
        departments={departments.map((d) => ({ id: d.id, name: d.name }))}
        roles={roles}
        reportCandidates={reportCandidates}
        canAssignAdmin={admin}
        redirectTo={`/employees/${id}`}
      />
    </DeskFormPage>
  );
}
