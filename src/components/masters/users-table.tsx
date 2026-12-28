import { RecordList } from "@/components/erp/module-pages";
import { UserRowActions } from "@/components/masters/user-row-actions";
import { formatDate } from "@/lib/format";
import { ROLE_LABELS } from "@/lib/permissions";

export type DeskUserTableRow = {
  id: string;
  name: string;
  subtitle?: string;
  email: string | null;
  phone: string | null;
  createdAt: string;
  updatedAt: string | null;
  userRoles: { role: { code: string; name: string } }[];
} & ({ account: true } | { account: false; contactRole: "supplier" | "customer" });

function directoryType(row: DeskUserTableRow) {
  return row.account ? "Account" : row.contactRole === "supplier" ? "Supplier" : "Customer";
}

export function UsersTable({
  users,
  sessionUserId,
}: {
  users: DeskUserTableRow[];
  sessionUserId: string;
}) {
  return (
    <RecordList<DeskUserTableRow> boardBy="kind"
      columns={[
        { id: "name", header: "Name", group: row => [row.name, row.subtitle].filter(Boolean).join(" · "), cell: (row) => (
          <div>{row.name}
            {row.subtitle && <div className="text-xs text-muted">{row.subtitle}</div>}
          </div>
        ) },
        { id: "kind", header: "Type", group: directoryType, cell: directoryType },
        { id: "email", header: "Email", cell: (row) => row.email || "\u2014" },
        { id: "phone", header: "Phone", cell: (row) => row.phone ?? "—" },
        {
          id: "roles",
          header: "Role",
          group: row => row.userRoles.map(link => ROLE_LABELS[link.role.code] ?? link.role.name).sort().join(", ") || "—",
          cell: (row) =>
            row.userRoles.map((link) => ROLE_LABELS[link.role.code] ?? link.role.name).join(", ") || "—",
        },
        {
          id: "created",
          header: "Created",
          headerClassName: "whitespace-nowrap",
          cellClassName: "whitespace-nowrap",
          cell: (row) => formatDate(row.createdAt),
        },
        {
          id: "updated",
          header: "Updated",
          headerClassName: "whitespace-nowrap",
          cellClassName: "whitespace-nowrap",
          cell: (row) => formatDate(row.updatedAt),
        },
        {
          id: "actions",
          header: "Action",
          headerClassName: "w-[120px] text-right",
          cellClassName: "text-right",
          stopRowClick: true,
          cell: (row) => (
            <UserRowActions id={row.id} name={row.name} self={row.account && row.id === sessionUserId}
              contactRole={row.account ? undefined : row.contactRole} />
          ),
        },
      ]}
      rows={users}
      getRowKey={(row) => row.account ? row.id : `${row.contactRole}:${row.id}`}
      getRowHref={(row) => row.account ? `/users/${row.id}` : `/users/${row.id}?contact=${row.contactRole}`}
      emptyTitle="No matching entries"
      emptyDetail="Try another search or clear the filters."
    />
  );
}
