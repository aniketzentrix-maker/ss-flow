import Link from "next/link";
import { Pencil } from "lucide-react";
import { DeskFormPage, DeskPageLabel, DeskSecondaryCta } from "@/components/desk";
import { requirePage } from "@/lib/access";
import { getEmployee } from "@/lib/queries";
import { listGrantablePermissions } from "@/modules/rbac/roles";
import { notFound } from "next/navigation";

export default async function EmployeeDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePage("employee.manage");
  const { id } = await params;
  const employee = await getEmployee(id, session.plantIds);
  if (!employee) notFound();
  const admin = session.roles.has("admin");
  const selectedCodes = employee.user?.userPermissions.length
    ? employee.user.userPermissions.map((row) => row.permission.code)
    : [
        ...new Set(
          employee.user?.userRoles.flatMap((link) => link.role.permissions.map((row) => row.permission.code)) ?? [],
        ),
      ];
  const catalog = await listGrantablePermissions(session, selectedCodes);
  const visiblePermissions = selectedCodes
    .map((code) => catalog.find((item) => item.code === code))
    .filter((item): item is (typeof catalog)[number] => Boolean(item));

  return (
    <DeskFormPage title={employee.name} detail={employee.code} backHref="/employees" backLabel="Back to employees">
      <DeskPageLabel label={employee.name} />
      {admin ? (
        <div className="mb-4 flex justify-end">
          <DeskSecondaryCta href={`/employees/${id}/edit`} icon={Pencil}>
            Edit employee record
          </DeskSecondaryCta>
        </div>
      ) : null}
      <dl className="grid gap-4 sm:grid-cols-2">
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
      </dl>

      <section className="mt-8 space-y-3">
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
      </section>

      <section className="mt-8 space-y-3">
        <h2 className="text-lg font-semibold">Software access</h2>
        {employee.user ? (
          <div className="rounded-xl border border-border bg-card p-4">
            {visiblePermissions.length ? <ul className="flex flex-wrap gap-2">
              {visiblePermissions.map((permission) => <li key={permission.code} className="rounded-full border border-border bg-muted/20 px-3 py-1.5 text-sm">{permission.name}</li>)}
            </ul> : <p className="text-sm text-muted">No permissions assigned.</p>}
          </div>
        ) : (
          <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted">
            This employee has no login yet. Edit the employee record and enable system login (linked user for
            authentication only), then return here to choose what they can do.
          </p>
        )}
      </section>
    </DeskFormPage>
  );
}
