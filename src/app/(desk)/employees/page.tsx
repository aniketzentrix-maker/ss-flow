import { Plus } from "lucide-react";
import { EmployeeDirectory } from "@/components/masters/employee-directory";
import { ModuleListPage } from "@/components/erp/module-pages";
import { DeskPrimaryCta } from "@/components/desk";
import { requirePage } from "@/lib/access";
import { listEmployees } from "@/lib/queries";

export default async function EmployeesPage() {
  const session = await requirePage("employee.manage");
  const employees = await listEmployees(session.plantIds);
  const admin = session.roles.has("admin");
  return (
    <ModuleListPage
      title="Employees"
      detail={
        admin
          ? "Open an employee to choose which screens they can use after login."
          : "Workforce records for your plant."
      }
      action={
        admin ? (
          <DeskPrimaryCta href="/employees/new" icon={Plus}>
            Create employee
          </DeskPrimaryCta>
        ) : undefined
      }
    >
      <EmployeeDirectory admin={admin} people={employees.map(row => ({
        id: row.id, code: row.code, name: row.name, email: row.email || row.user?.email || "",
        role: row.designationRecord?.name || row.designation || "No designation",
        department: row.department?.name || "No department",
        manager: row.supervisor ? row.supervisor.name + " · " + row.supervisor.code : "No manager",
        active: row.active, self: row.userId === session.userId,
      }))} />
    </ModuleListPage>
  );
}
