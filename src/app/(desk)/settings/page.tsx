import Link from "next/link";
import { PageHeader, SimpleTable } from "@/components/ui";
import { requireAnyPage } from "@/lib/access";
import { plantSetup } from "@/lib/queries";

export default async function SettingsPage() {
  const session = await requireAnyPage("plant.manage", "role.manage", "employee.manage", "user.manage");
  const canManagePlant = session.permissions.has("plant.manage");
  const setup = canManagePlant ? await plantSetup(session.plantIds) : null;

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" detail="Manage access, employee logins, roles and plant setup from one place." />
      <section className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {session.permissions.has("role.manage") ? (
          <Link href="/roles" className="rounded-2xl border border-border bg-card p-5 transition hover:border-accent">
            <h2 className="font-semibold">Roles & permissions</h2>
            <p className="mt-1 text-sm text-muted">Create roles and choose which screens and actions each role can access.</p>
          </Link>
        ) : null}
        {session.permissions.has("user.manage") ? (
          <Link href="/users" className="rounded-2xl border border-border bg-card p-5 transition hover:border-accent">
            <h2 className="font-semibold">Users & role assignment</h2>
            <p className="mt-1 text-sm text-muted">Manage login accounts and assign or update their system roles.</p>
          </Link>
        ) : null}
        {session.permissions.has("employee.manage") ? (
          <Link href="/employees" className="rounded-2xl border border-border bg-card p-5 transition hover:border-accent">
            <h2 className="font-semibold">Employees & software access</h2>
            <p className="mt-1 text-sm text-muted">Manage employee records, login access and employee-specific permissions.</p>
          </Link>
        ) : null}
        {canManagePlant ? (
          <Link href="/products" className="rounded-2xl border border-border bg-card p-5 transition hover:border-accent">
            <h2 className="font-semibold">Product catalog</h2>
            <p className="mt-1 text-sm text-muted">Manage product categories, units, families and SKUs.</p>
          </Link>
        ) : null}
      </section>
      {session.permissions.has("machine.manage") ? (
        <section className="rounded-2xl border border-border bg-card p-4">
          <h2 className="mb-2 text-sm font-semibold">Plant assets</h2>
          <div className="flex flex-wrap gap-4 text-sm font-semibold">
            <Link href="/machines" className="text-accent underline-offset-2 hover:underline">Machines</Link>
            <Link href="/dies" className="text-accent underline-offset-2 hover:underline">Dies</Link>
          </div>
        </section>
      ) : null}
      {setup ? (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Plant setup</h2>
          <SimpleTable columns={["Plant", "Code"]} rows={setup.plants.map((row) => [row.name, row.code])} />
          <SimpleTable columns={["Department"]} rows={setup.departments.map((row) => [row.name])} />
          <SimpleTable columns={["Warehouse", "Locations"]} rows={setup.warehouses.map((row) => [row.name, row.locations.map((location) => location.code).join(", ")])} />
          <SimpleTable columns={["Shift", "Hours"]} rows={setup.shifts.map((row) => [row.name, `${row.startTime}–${row.endTime}`])} />
        </section>
      ) : null}
    </div>
  );
}
