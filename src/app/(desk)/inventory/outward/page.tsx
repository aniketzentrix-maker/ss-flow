import { ModuleListPage, RecordList } from "@/components/erp/module-pages";
import { PickPanel } from "@/components/inventory/production-panels";
import { inventoryProductOptions } from "@/modules/inventory/product-options";
import { issueStockWhere } from "@/modules/inventory/issue-stock";
import { catalogStock } from "@/modules/masters/catalog-stock";
import { prisma } from "@/db";
import { CreateDialog } from "@/components/create-dialog";
import { StockOutForm } from "@/components/inventory/stock-out-form";
import { InventoryFilterBar } from "@/components/inventory/filter-bar";
import { InventoryPager } from "@/components/inventory/pager";
import { ListingCards } from "@/components/listing-cards";
import { primaryPlant, requirePage } from "@/lib/access";
import { formatQty, when } from "@/lib/format";
import { parseInventoryFilters, type InventorySearchParams } from "@/modules/inventory/filters";
import { listStockMovements } from "@/modules/inventory/queries";

export default async function StockOutPage({ searchParams }: { searchParams: Promise<InventorySearchParams> }) {
  const plantId = primaryPlant(await requirePage("inventory.move"));
  const filters = parseInventoryFilters({ ...await searchParams, type: "stock_out" }, [plantId]);
  const catalog = await catalogStock([plantId]);
  const [list, balances] = await Promise.all([
    listStockMovements(filters, true),
    prisma.stockBalance.findMany({
      where: issueStockWhere(plantId, catalog.ids()),
      select: {
        id: true, availableQty: true, uom: true, location: { select: { name: true } },
        batch: { select: { materialId: true, batchNo: true, grade: true, thickness: true, width: true } },
      },
      orderBy: [{ batch: { material: { name: "asc" } } }, { batch: { batchNo: "asc" } }],
    }),
  ]);
  const catalogProducts = inventoryProductOptions(catalog.options);
  const allowed = new Set(catalogProducts.map(p => p.id));
  const choices = balances.flatMap(({ id, availableQty, uom, batch, location }) => {
    const product = catalog.byMaterial.get(batch.materialId);
    if (!product || !allowed.has(product.productId)) return [];
    return [{
      id, materialId: product.productId, name: product.name,
      batch: [batch.batchNo, batch.grade, batch.thickness && batch.thickness + " mm thick",
        batch.width && batch.width + " mm wide", location.name].filter(Boolean).join(" / "),
      available: availableQty.toString(), uom,
    }];
  });
  return (
    <ModuleListPage title="Stock Out" detail="Issue available stock directly. For an issue already recorded against a job or dispatch, skip this entry."
      action={<CreateDialog label="Issue stock" title="Stock Out"><StockOutForm choices={choices} /></CreateDialog>}>
      <details className="rounded-xl border border-border bg-card p-4">
        <summary className="cursor-pointer font-semibold text-accent">Production issue · link material to a work order</summary>
        <p className="my-3 text-sm">Use this when production needs WIP tracking by work order and process. For a department issue to RM, SL, ACC, or Laser without a work order, use Issue stock above and select the department. Only valued, QC-passed stock is eligible here.</p>
        <PickPanel plantId={plantId} mode="issue"/>
      </details>
      <ListingCards cards={[["Stock Out entries", list.total], ...["Production", "RM", "SL", "ACC", "Laser", "Customer", "Other"].map(
        (name): [string, number] => [name, list.counts?.[name] ?? 0])]} />
      <InventoryFilterBar action="/inventory/outward" fields={["q", "material", "from", "to"]} options={{ catalogProducts, plants: [], categories: [], grades: [], uoms: [] }} />
      <RecordList boardBy="dest" rows={list.rows} getRowKey={row => row.id} emptyTitle="No matching stock issues"
        columns={[
          { id: "date", header: "Issue date", cell: row => when(row.when) },
          { id: "material", header: "Material", cell: row => row.material },
          { id: "batch", header: "Batch", cell: row => row.batchNo },
          { id: "qty", header: "Issued", cell: row => formatQty(row.qty, row.uom) },
          { id: "dest", group: row => row.destination, header: "Destination", cell: row => row.destination },
          { id: "user", header: "Issued by", cell: row => row.performedBy },
          { id: "remarks", header: "Remarks", cell: row => row.reason || "-" },
        ]} />
      <InventoryPager action="/inventory/outward" page={list.page} pageSize={list.pageSize} total={list.total} />
    </ModuleListPage>
  );
}
