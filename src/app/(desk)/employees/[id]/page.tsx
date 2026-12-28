import Link from "next/link";
import { Pencil } from "lucide-react";
import { EmployeeAccessForm } from "@/components/employee-actions";
import { RecordPage } from "@/components/erp/module-pages";
import { DeskPageLabel, DeskSecondaryCta } from "@/components/desk";
import { requirePage } from "@/lib/access";
import { getEmployee } from "@/lib/queries";
import { listGrantablePermissions } from "@/modules/rbac/roles";
import { notFound } from "next/navigation";

export default async function EmployeeDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePage("employee.manage");
  const { id } = await params;
  const [employee, catalog] = await Promise.all([
    getEmployee(id, session.plantIds),
    listGrantablePermissions(session),
  ]);
  if (!employee) notFound();
  const admin = session.roles.has("admin");
  const selectedCodes = employee.user?.userPermissions.length
    ? employee.user.userPermissions.map((row) => row.permission.code)
    : [
        ...new Set(
          employee.user?.userRoles.flatMap((link) => link.role.permissions.map((row) => row.permission.code)) ?? [],
        ),
      ];
  const grantable = catalog.filter((item) => session.permissions.has(item.code) || session.roles.has("admin"));

  return (
    <RecordPage title={employee.name} detail={employee.code} backHref="/employees" backLabel="Back to employees"
      primary={admin && <DeskSecondaryCta href={"/employees/" + id + "/edit"} icon={Pencil}>Edit employee</DeskSecondaryCta>}
      tabs={[
        { id: "work", label: "Work Information", content: <dl className="grid gap-4 sm:grid-cols-2">
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-[var(--ink-muted)]">Employee ID</dt>
          <dd className="mt-1 text-sm">{employee.code}</dd>
        </div>
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-[var(--ink-muted)]">Email</dt>
          <dd className="mt-1 text-sm">{employee.email || employee.user?.email || "—"}</dd>
        </div>
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-[var(--ink-muted)]">Phone</dt>
          <dd className="mt-1 text-sm">{employee.phone || employee.user?.phone || "—"}</dd>
        </div>
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-[var(--ink-muted)]">Role</dt>
          <dd className="mt-1 text-sm">{employee.designationRecord?.name ?? employee.designation ?? "—"}</dd>
        </div>
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-[var(--ink-muted)]">Reporting manager</dt>
          <dd className="mt-1 text-sm">
            {employee.supervisor ? (
              <Link href={`/employees/${employee.supervisor.id}`} className="text-[var(--accent)] hover:underline">
                {employee.supervisor.name} ({employee.supervisor.code})
              </Link>
            ) : (
              "—"
            )}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-[var(--ink-muted)]">Status</dt>
          <dd className="mt-1 text-sm capitalize">{employee.employmentStatus.replaceAll("_", " ")}</dd>
        </div>
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-[var(--ink-muted)]">Login</dt>
          <dd className="mt-1 text-sm">{employee.loginEnabled ? employee.user?.email ?? "Enabled" : "Disabled"}</dd>
        </div>
        {[["Department", employee.department?.name], ["Shift", employee.shift?.name], ["Machine", employee.assignedMachine?.name]].map(([label,value]) => <div key={label}><dt className="text-xs font-medium uppercase text-muted">{label}</dt><dd className="mt-1 text-sm">{value || "—"}</dd></div>)}
      </dl> },
        { id: "team", label: "Reporting Structure", shortcut: { label: "Direct reports", count: employee.reports.length }, content: <section className="space-y-3">
        <h2 className="text-lg font-semibold">Employees reporting under {employee.name}</h2>
        {employee.reports.length ? (
          <ul className="space-y-2 rounded-xl border border-border bg-card p-4 text-sm">
            {employee.reports.map((row) => (
              <li key={row.id}>
                <Link href={`/employees/${row.id}`} className="font-medium text-[var(--accent)] hover:underline">
                  {row.name}
                </Link>
                <span className="text-muted">
                  {" "}
                  · {row.code} · {row.designationRecord?.name ?? row.designation ?? "No role"}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted">
            No employees are assigned under this person yet. Use Edit employee record to assign direct reports.
          </p>
        )}
      </section> },
        { id: "rights", label: "Access Rights", content: <section className="space-y-3">
        <h2 className="text-lg font-semibold">Software access</h2>
        {employee.user ? (
          <EmployeeAccessForm
            employeeId={employee.id}
            name={employee.name}
            code={employee.code}
            permissions={grantable}
            selectedCodes={selectedCodes}
          />
        ) : (
          <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted">
            This employee has no login yet. Edit the employee record and enable system login (linked user for
            authentication only), then return here to choose what they can do.
          </p>
        )}
      </section> },
      ]}>
      <DeskPageLabel label={employee.name} />
      <div className="flex items-center gap-4">
        <span className="grid size-16 shrink-0 place-items-center rounded-lg bg-teal-100 text-2xl font-semibold text-teal-800">{employee.name.slice(0, 1).toUpperCase()}</span>
        <div><p className="text-lg font-medium">{employee.designationRecord?.name || employee.designation || "Employee"}</p>
          <p className="text-sm text-muted">{[employee.department?.name, employee.active ? "Active" : "Inactive"].filter(Boolean).join(" · ")}</p></div>
      </div>
    </RecordPage>
  );
}
