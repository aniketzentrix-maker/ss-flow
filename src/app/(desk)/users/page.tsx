import { AutoFilters } from "@/components/auto-filters";
import { ListingCards } from "@/components/listing-cards";
import { ListingPagination } from "@/components/listing-pagination";
import { controlClass } from "@/components/ui";
import { listPage, pageRows } from "@/lib/listing";
import { Plus } from "lucide-react";
import { UsersTable, type DeskUserTableRow } from "@/components/masters/users-table";
import { DeskListShell, DeskPrimaryCta } from "@/components/desk";
import { requirePage } from "@/lib/access";
import { roleCodesForSelect } from "@/lib/permissions";
import { listDeskUsers, listDirectoryContacts } from "@/lib/queries";

export default async function UsersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const params = await searchParams;
  const page = listPage(params.page);
  const q = String(params.q ?? "").trim().slice(0, 120);
  const session = await requirePage("user.manage");
  const [users, contacts] = await Promise.all([
    listDeskUsers(session.plantIds),
    listDirectoryContacts(session.plantIds),
  ]);
  const byId = new Map(contacts.map(contact => [contact.role + ":" + contact.id, contact]));
  const roleOptions = roleCodesForSelect(true);
  const rows: DeskUserTableRow[] = users.map((row) => ({
    account: true,
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone?.trim() || row.employee?.phone?.trim() || null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    userRoles: row.userRoles.map((link) => ({
      role: { code: link.role.code, name: link.role.name },
    })),
  }));
  for (const [index, user] of users.entries()) {
    for (const role of ["supplier", "customer"] as const) {
      const id = role === "supplier" ? user.supplierId : user.customerId;
      if (!id) continue;
      const key = role + ":" + id;
      const contact = byId.get(key);
      const row = rows[index];
      if (!contact) {
        row.userRoles = row.userRoles.filter(link => link.role.code !== role);
        continue;
      }
      byId.delete(key);
      if (!row.userRoles.some(link => link.role.code === role)) {
        row.userRoles.push({ role: { code: role, name: role } });
      }
      row.phone ||= contact.phone;
      row.subtitle = [contact.code, contact.name !== row.name && contact.name].filter(Boolean).join(" / ");
    }
  }
  for (const [key, contact] of byId) {
    rows.push({
      id: key, account: false, name: contact.name,
      subtitle: [contact.code, contact.contact !== contact.name && contact.contact].filter(Boolean).join(" / "),
      email: contact.email, phone: contact.phone,
      createdAt: contact.createdAt?.toISOString() ?? "", updatedAt: null,
      userRoles: [{ role: { code: contact.role, name: contact.role } }],
    });
  }
  rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  const hasRole = (row: DeskUserTableRow, code: string) => row.userRoles.some(link => link.role.code === code);
  const term = q.toLowerCase();
  const matches = rows.filter(row =>
    (!params.role || hasRole(row, params.role)) &&
    (!params.login || row.account === (params.login === "account")) &&
    (!term || [row.name, row.subtitle, row.phone, row.email].some(value => value?.toLowerCase().includes(term)))
  );

  return (
    <DeskListShell
      title="Users"
      detail="Browse staff accounts, suppliers and customers. Contacts without a login are listed for reference."
      action={
        <DeskPrimaryCta href="/users/new" icon={Plus}>
          Create user
        </DeskPrimaryCta>
      }
    >
      <ListingCards cards={[["Directory entries", matches.length], ["Accounts", matches.filter(r => r.account).length],
        ["Suppliers", matches.filter(r => hasRole(r, "supplier")).length], ["Customers", matches.filter(r => hasRole(r, "customer")).length]]} />
      <AutoFilters className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="grid gap-1 text-sm">Search
          <input className={controlClass} type="search" name="q" defaultValue={q} placeholder="Name, code, phone or email" />
        </label>
        <label className="grid gap-1 text-sm">Role
          <select className={controlClass} name="role" defaultValue={params.role}>
            <option value="">All roles</option>
            {roleOptions.map(r => <option key={r.code} value={r.code}>{r.label}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm">Login
          <select className={controlClass} name="login" defaultValue={params.login}>
            <option value="">All entries</option>
            <option value="account">With login</option>
            <option value="contact">Without login</option>
          </select>
        </label>
      </AutoFilters>
      <UsersTable users={pageRows(matches, page)} sessionUserId={session.userId} />
      <ListingPagination path="/users" filters={params} page={page} pageSize={20} total={matches.length} noun="entries" />
    </DeskListShell>
  );
}
