import { Plus } from "lucide-react";
import { UsersTable, type DeskUserTableRow } from "@/components/masters/users-table";
import { DeskListShell, DeskPrimaryCta } from "@/components/desk";
import { requirePage } from "@/lib/access";
import { roleCodesForSelect } from "@/lib/permissions";
import { listDeskUsers, listDirectoryContacts } from "@/lib/queries";

export default async function UsersPage() {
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
  rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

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
      <UsersTable users={rows} sessionUserId={session.userId} roleOptions={roleOptions} />
    </DeskListShell>
  );
}
