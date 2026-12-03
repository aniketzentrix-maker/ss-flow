import { Plus } from "lucide-react";
import { EmployeeRowActions } from "@/components/masters/employee-row-actions";
import { DataTable, DeskListShell, DeskPrimaryCta } from "@/components/desk";
import { requirePage } from "@/lib/access";
import { listEmployees } from "@/lib/queries";

export default async function EmployeesPage() {
  const session = await requirePage("employee.manage");
  const employees = await listEmployees(session.plantIds);
  const admin = session.roles.has("admin");
  return (
    <DeskListShell
      title="Employees"
      detail={
        admin
          ? "Open an employee to choose which screens they can use after login."
          : "Workforce records for your plant."
      }
      action={
        admin ? (
          <DeskPrimaryCta href="/users/new" icon={Plus}>
            Create employee
          </DeskPrimaryCta>
        ) : undefined
      }
    >
      <DataTable
        columns={[
          { id: "code", header: "Employee ID", cell: (row) => row.code },
          {
            id: "name",
            header: "Name",
            cell: (row) => (row.active ? row.name : `${row.name} · inactive`),
          },
          {
            id: "email",
            header: "Email",
            cell: (row) => row.email || row.user?.email || "—",
          },
          {
            id: "designation",
            header: "Designation",
            cell: (row) =>
              row.designationRecord?.name ?? row.designation ?? "—",
          },
          {
            id: "manager",
            header: "Reporting manager",
            cell: (row) =>
              row.supervisor
                ? `${row.supervisor.name} (${row.supervisor.code})`
                : "—",
          },
          {
            id: "reports",
            header: "Direct reports",
            cell: (row) => String(row._count.reports),
          },
          {
            id: "actions",
            header: "Action",
            headerClassName: "w-[120px] text-right",
            cellClassName: "text-right",
            stopRowClick: true,
            cell: (row) => (
              <EmployeeRowActions
                id={row.id}
                self={row.userId === session.userId}
                canAdmin={admin}
              />
            ),
          },
        ]}
        rows={employees}
        getRowKey={(row) => row.id}
        getRowHref={(row) => `/employees/${row.id}`}
        emptyTitle="No employees yet"
        emptyDetail="Add shop-floor staff and optional system logins."
        emptyAction={
          admin ? (
            <DeskPrimaryCta href="/employees/new" icon={Plus}>
              Create employee record
            </DeskPrimaryCta>
          ) : undefined
        }
      />
    </DeskListShell>
  );
}
