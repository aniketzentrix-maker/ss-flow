import { ModuleListPage, RecordList } from "@/components/erp/module-pages";
import { InventoryCards } from "@/components/listing-cards";
import { Suspense } from "react";
import { InventoryFilterBar } from "@/components/inventory/filter-bar";
import { InventoryPager } from "@/components/inventory/pager";
import { SortHeader } from "@/components/inventory/sort-header";
import { StatusBadge } from "@/components/status-badge";
import { plantIdsForSession, requirePage } from "@/lib/access";
import { formatQty, labelFor, toneFor, when } from "@/lib/format";
import { parseInventoryFilters, type InventorySearchParams } from "@/modules/inventory/filters";
import { inventoryFilterOptions, listStockRegister } from "@/modules/inventory/queries";

export default async function StockRegisterPage({
  searchParams,
}: {
  searchParams: Promise<InventorySearchParams>;
}) {
  const session = await requirePage("inventory.view");
  const plantIds = await plantIdsForSession(session);
  const params = await searchParams;
  const filters = parseInventoryFilters(params, plantIds);
  const [list, options] = await Promise.all([listStockRegister(filters), inventoryFilterOptions(plantIds)]);
  const canExport = session.permissions.has("report.export");
  const exportQuery = new URLSearchParams(
    Object.entries(params).filter((entry): entry is [string, string] => Boolean(entry[1])),
  );
  exportQuery.set("kind", "register");

  return (
    <ModuleListPage
      title="Stock register"
      detail="Available warehouse stock by material. Select a material for its batches and movement history."
      action={
        canExport ? (
          <a
            className="inline-flex h-11 items-center rounded-[10px] border border-border bg-card px-4 text-sm font-semibold hover:border-accent"
            href={`/api/v1/inventory/export?${exportQuery.toString()}`}
          >
            Export CSV
          </a>
        ) : null
      }
    >
      <Suspense>
        <InventoryCards label="Stock entries" list={list} />
        <InventoryFilterBar
          action="/inventory/register"
          fields={["q", "plant", "category", "material", "grade", "form", "uom", "status", "thickness", "minAvailable", "maxAvailable"]}
          options={options}
          searchPlaceholder="Material name or SKU"
        />
      </Suspense>
      <RecordList boardBy="status"
        columns={[
          { id: "code", label: "SKU", header: <SortHeader action="/inventory/register" id="code" label="SKU" />, cell: (row) => row.code },
          { id: "name", label: "Material", header: <SortHeader action="/inventory/register" id="name" label="Material" />, cell: (row) => row.name },
          { id: "category", group: row => row.category, label: "Category", header: <SortHeader action="/inventory/register" id="category" label="Category" />, cell: (row) => row.category },
          { id: "form", group: row => row.productForm, header: "Form", cell: (row) => row.productForm },
          { id: "grade", group: row => row.grade, header: "Grade", cell: (row) => row.grade },
          { id: "dims", header: "Thickness", cell: (row) => row.thickness ?? "—" },
          { id: "width", header: "Width", cell: (row) => row.width ?? "-" },
          { id: "location", group: row => row.location, header: "Location", cell: (row) => row.location },
          { id: "available", label: "Available", header: <SortHeader action="/inventory/register" id="available" label="Available" />, cell: (row) => formatQty(row.available, row.uom) },
          { id: "rejected", label: "Rejected", header: <SortHeader action="/inventory/register" id="rejected" label="Rejected" />, cell: (row) => formatQty(row.rejected, row.uom) },
          { id: "moved", header: "Last movement", cell: (row) => when(row.lastMovementAt) },
          { id: "status", group: row => labelFor(row.status), header: "Status", cell: (row) => <StatusBadge label={labelFor(row.status)} tone={toneFor(row.status)} /> },
        ]}
        rows={list.rows}
        getRowKey={(row) => `${row.plantId}-${row.materialId}`}
        getRowHref={(row) => `/inventory/materials/${row.materialId}`}
        emptyTitle="No stock rows match these filters"
        emptyDetail="Clear filters or post a goods receipt to create batch balances."
      />
      <InventoryPager action="/inventory/register" page={list.page} pageSize={list.pageSize} total={list.total} />
    </ModuleListPage>
  );
}
