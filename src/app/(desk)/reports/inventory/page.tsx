import { DataTable, DeskListShell } from "@/components/desk";
import { FilterLayout } from "@/components/filter-layout";
import { InventoryFilterBar } from "@/components/inventory/filter-bar";
import { plantIdsForSession, requirePage } from "@/lib/access";
import { formatQty } from "@/lib/format";
import { parseInventoryFilters, type InventorySearchParams } from "@/modules/inventory/filters";
import { inventoryFilterOptions, listStockRegisterAll } from "@/modules/inventory/queries";

export default async function InventoryReportPage({ searchParams }: { searchParams: Promise<InventorySearchParams> }) {
  const session = await requirePage("report.view");
  const plantIds = await plantIdsForSession(session);
  const params = await searchParams;
  const filters = parseInventoryFilters(params, plantIds);
  const [rows, options] = await Promise.all([listStockRegisterAll(filters), inventoryFilterOptions(plantIds)]);
  return <DeskListShell title="Inventory reports" detail="Material-wise stock report showing product, category, location, and every quantity bucket.">
    <FilterLayout filter={<InventoryFilterBar action="/reports/inventory" fields={["q", "category", "material", "grade", "form", "uom", "status", "from", "to", "minAvailable", "maxAvailable"]} options={options} />}>
    <DataTable columns={[
      { id: "material", header: "Material", cell: (row) => <span>{row.name}<br /><span className="text-xs text-muted">{row.code} · {row.category}</span></span> },
      { id: "plant", header: "Factory", cell: (row) => row.plant },
      { id: "location", header: "Location", cell: (row) => row.location },
      { id: "available", header: "Available", cell: (row) => formatQty(row.available, row.uom) },
      { id: "reserved", header: "Reserved", cell: (row) => formatQty(row.reserved, row.uom) },
      { id: "qc", header: "QC hold", cell: (row) => formatQty(row.qcHold, row.uom) },
      { id: "wip", header: "WIP", cell: (row) => formatQty(row.wip, row.uom) },
      { id: "finished", header: "Finished", cell: (row) => formatQty(row.finished, row.uom) },
      { id: "rejected", header: "Rejected", cell: (row) => formatQty(row.rejected, row.uom) },
      { id: "physical", header: "Physical", cell: (row) => formatQty(row.physical, row.uom) },
    ]} rows={rows} getRowKey={(row) => `${row.plantId}-${row.materialId}`} getRowHref={(row) => `/inventory/materials/${row.materialId}`} emptyTitle="No inventory rows" />
    </FilterLayout>
  </DeskListShell>;
}
