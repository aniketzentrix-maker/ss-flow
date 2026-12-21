import { inventoryProductOptions } from "@/modules/inventory/product-options";
import { catalogStock } from "@/modules/masters/catalog-stock";
import { prisma } from "@/db";
import { CreateDialog } from "@/components/create-dialog";
import { DataTable, DeskListShell } from "@/components/desk";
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
  const [list, balances, catalog] = await Promise.all([
    listStockMovements(filters, true),
    prisma.stockBalance.findMany({
      where: { plantId, availableQty: { gt: 0 }, batch: { plantId, qualityStatus: "pass" }, location: { warehouse: { plantId } } },
      select: {
        id: true, availableQty: true, uom: true, location: { select: { name: true } },
        batch: { select: { materialId: true, batchNo: true, grade: true, thickness: true, width: true } },
      },
      orderBy: [{ batch: { material: { name: "asc" } } }, { batch: { batchNo: "asc" } }],
    }),
    catalogStock([plantId]),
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
    <DeskListShell title="Stock Out" detail="Issue available stock directly. For an issue already recorded against a job or dispatch, skip this entry."
      action={<CreateDialog label="Issue stock" title="Stock Out"><StockOutForm choices={choices} /></CreateDialog>}>
      <ListingCards cards={[["Stock Out entries", list.total], ...["Production", "Customer", "Other"].map(
        (name): [string, number] => [name, list.counts?.[name] ?? 0])]} />
      <InventoryFilterBar action="/inventory/outward" fields={["q", "material", "from", "to"]} options={{ catalogProducts, plants: [], categories: [], grades: [], uoms: [] }} />
      <DataTable rows={list.rows} getRowKey={row => row.id} emptyTitle="No matching stock issues"
        columns={[
          { id: "date", header: "Issue date", cell: row => when(row.when) },
          { id: "material", header: "Material", cell: row => row.material },
          { id: "batch", header: "Batch", cell: row => row.batchNo },
          { id: "qty", header: "Issued", cell: row => formatQty(row.qty, row.uom) },
          { id: "dest", header: "Destination", cell: row => row.destination },
          { id: "user", header: "Issued by", cell: row => row.performedBy },
          { id: "remarks", header: "Remarks", cell: row => row.reason || "-" },
        ]} />
      <InventoryPager action="/inventory/outward" page={list.page} pageSize={list.pageSize} total={list.total} />
    </DeskListShell>
  );
}
