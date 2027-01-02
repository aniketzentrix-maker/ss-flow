import { Plus } from "lucide-react";
import { DataTable, DeskListShell, DeskPrimaryCta } from "@/components/desk";
import { requirePage } from "@/lib/access";
import { listAllSuppliers } from "@/lib/queries";

export default async function SuppliersPage() {
  await requirePage("purchase.manage");
  const suppliers = await listAllSuppliers();
  return <DeskListShell title="Suppliers" detail="Manage vendor information, addresses and supplier portal identities." action={<DeskPrimaryCta href="/suppliers/new" icon={Plus}>Create supplier</DeskPrimaryCta>}>
    <DataTable columns={[{ id: "code", header: "Code", cell: (row) => row.code }, { id: "name", header: "Supplier name", cell: (row) => row.name }, { id: "mobile", header: "Mobile", cell: (row) => row.mobile || row.phone || "—" }, { id: "email", header: "Email", cell: (row) => row.email || "—" }, { id: "city", header: "City", cell: (row) => row.city || "—" }, { id: "address", header: "Address", cell: (row) => [row.building, row.street, row.city, row.state].filter(Boolean).join(", ") || "—" }]} rows={suppliers} getRowKey={(row) => row.id} emptyTitle="No suppliers yet" emptyDetail="Create a supplier to use it on purchase orders." emptyAction={<DeskPrimaryCta href="/suppliers/new" icon={Plus}>Create supplier</DeskPrimaryCta>} />
  </DeskListShell>;
}
