import { Plus } from "lucide-react";
import { Suspense } from "react";
import { CategoryRowActions } from "@/components/masters/category-row-actions";
import { BusinessKindBadge } from "@/components/masters/business-kind-badge";
import { ProductCatalogFilters } from "@/components/masters/product-catalog-filters";
import { ProductCatalogTabs, type ProductCatalogTab } from "@/components/masters/product-catalog-tabs";
import { CatalogProductRowActions } from "@/components/masters/catalog-product-row-actions";
import { DataTable, DeskListShell, DeskPrimaryCta } from "@/components/desk";
import { requirePage } from "@/lib/access";
import {
  decorateCategories,
  inferBusinessKindForProduct,
  isBusinessRootCode,
  type BusinessKind,
} from "@/lib/domain/business-categories";
import { listAllProductCategories } from "@/modules/masters/categories";
import {
  listDistinctCatalogProducts,
  listDistinctUnits,
  listCatalogProductPickerOptions,
  dedupeProductsBySku,
} from "@/modules/masters/product-catalog";
import { listAllGrades, listAllFinishes } from "@/modules/masters/grades-finishes";
import { listAllSpecOptions } from "@/modules/masters/spec-options";
import { GradeMasterTable } from "@/components/masters/grade-master-table";
import { FinishMasterTable } from "@/components/masters/finish-master-table";
import { SpecOptionsMasterTable } from "@/components/masters/spec-options-master-table";
import { UnitMasterTable } from "@/components/masters/unit-master-table";

function matchesQuery(haystack: string, q: string) {
  return haystack.toLowerCase().includes(q.toLowerCase());
}

async function timed<T>(label: string, run: () => Promise<T>): Promise<T> {
  const start = performance.now();
  try {
    return await run();
  } finally {
    if (process.env.NODE_ENV === "development") {
      console.info(`[perf] ${label}: ${Math.round(performance.now() - start)}ms`);
    }
  }
}

export default async function ProductsHubPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; q?: string; business?: string; plant?: string }>;
}) {
  const pageStart = performance.now();
  const session = await timed("requirePage(plant.manage)", () => requirePage("plant.manage"));
  const { tab: tabRaw, q = "", business: businessRaw } = await searchParams;
  const tab = (["products", "categories", "grades", "finishes", "specs", "units"].includes(tabRaw ?? "")
    ? tabRaw
    : "products") as ProductCatalogTab;
  const business = (["trading", "manufactured"].includes(businessRaw ?? "") ? businessRaw : "") as
    | BusinessKind
    | "";
  const query = q.trim();
  const activePlantId = session.plantIds[0] ?? "";

  const needsFullCatalog = tab === "products";
  const needsProductPicker = tab === "grades" || tab === "finishes";
  const needsCategories = tab === "categories";
  const needsUnits = tab === "units";

  const [catalogProducts, productPicker, categories, units, grades, finishes, specOptions] =
    await Promise.all([
      needsFullCatalog
        ? timed("listDistinctCatalogProducts", () =>
            listDistinctCatalogProducts({
              q: query || undefined,
              preferPlantIds: session.plantIds,
              // Products table already filters to the active plant — scope at the DB.
              plantIds: session.plantIds.length ? session.plantIds : undefined,
            }),
          )
        : Promise.resolve([] as Awaited<ReturnType<typeof listDistinctCatalogProducts>>),
      needsProductPicker
        ? timed("listCatalogProductPickerOptions", () =>
            listCatalogProductPickerOptions({ preferPlantIds: session.plantIds }),
          )
        : Promise.resolve([] as Awaited<ReturnType<typeof listCatalogProductPickerOptions>>),
      needsCategories
        ? timed("listAllProductCategories", () => listAllProductCategories({ activeOnly: false }))
        : Promise.resolve([] as Awaited<ReturnType<typeof listAllProductCategories>>),
      needsUnits
        ? timed("listDistinctUnits", () => listDistinctUnits())
        : Promise.resolve([] as Awaited<ReturnType<typeof listDistinctUnits>>),
      tab === "grades"
        ? timed("listAllGrades", () =>
            listAllGrades({ plantIds: session.plantIds, q: query || undefined, activeOnly: true }),
          )
        : Promise.resolve([] as Awaited<ReturnType<typeof listAllGrades>>),
      tab === "finishes"
        ? timed("listAllFinishes", () =>
            listAllFinishes({ plantIds: session.plantIds, q: query || undefined, activeOnly: true }),
          )
        : Promise.resolve([] as Awaited<ReturnType<typeof listAllFinishes>>),
      tab === "specs"
        ? timed("listAllSpecOptions", () =>
            listAllSpecOptions({ plantIds: session.plantIds, q: query || undefined }),
          )
        : Promise.resolve([] as Awaited<ReturnType<typeof listAllSpecOptions>>),
    ]);

  if (process.env.NODE_ENV === "development") {
    console.info(
      `[perf] /products?tab=${tab} total: ${Math.round(performance.now() - pageStart)}ms`,
    );
  }

  const decoratedCategories = decorateCategories(categories);

  const filteredCatalog = dedupeProductsBySku(
    catalogProducts.filter((row) => {
      if (activePlantId && row.plant.id !== activePlantId) return false;
      const kind = inferBusinessKindForProduct({
        sku: row.sku,
        name: row.name,
        productType: row.productType,
        supplyMode: row.supplyMode,
        category: row.category,
      });
      if (business && kind !== business) return false;
      return true;
    }),
  );

  const filteredCategories = decoratedCategories.filter((row) => {
    if (business && row.businessKind !== business) return false;
    if (query) return [row.code, row.name].some((value) => matchesQuery(value, query));
    return true;
  });

  const title =
    tab === "categories"
      ? "Product catalog · Categories"
      : tab === "grades"
        ? "Product catalog · Grade Master"
        : tab === "finishes"
          ? "Product catalog · Finish Master"
          : tab === "specs"
            ? "Product catalog · Specifications Master"
            : tab === "units"
              ? "Product catalog · Units"
              : "Product catalog";

  const detail =
    tab === "grades"
      ? "Reusable material grades with product-specific compatibility mappings. Add or associate grades with products."
      : tab === "finishes"
        ? "Reusable surface finishes with product-specific compatibility mappings. Add or associate finishes with products."
        : tab === "specs"
          ? "Reusable product specification options (thicknesses, diameters, widths, lengths, etc.). Add and manage options across products."
          : tab === "units"
            ? "Shared unit catalog across plants. Add or edit symbols (e.g. kg, MT, pcs)."
            : "Every product sits under Trading Products or Manufactured Products. Subcategories (coil, sheet, utensils, and so on) stay under those two lines.";

  return (
    <DeskListShell
      title={title}
      detail={detail}
      action={
        tab === "products" ? (
          <DeskPrimaryCta href="/products/new" icon={Plus}>
            Create product
          </DeskPrimaryCta>
        ) : tab === "categories" ? (
          <DeskPrimaryCta href="/categories/new" icon={Plus}>
            Create subcategory
          </DeskPrimaryCta>
        ) : null
      }
    >
      <ProductCatalogTabs active={tab} q={query || undefined} business={business || undefined} />
      {tab === "products" || tab === "categories" ? (
        <Suspense>
          <ProductCatalogFilters tab={tab} />
        </Suspense>
      ) : null}

      {tab === "products" ? (
        <DataTable
          columns={[
            { id: "sku", header: "SKU", cell: (row) => row.sku },
            { id: "name", header: "Product", cell: (row) => row.name },
            { id: "specifications", header: "Active specs", cell: (row) => row._count.variants },
            { id: "status", header: "Status", cell: (row) => row.isActive ? "Active" : "Inactive" },
            {
              id: "business",
              header: "Category",
              cell: (row) => (
                <BusinessKindBadge
                  kind={inferBusinessKindForProduct({
                    sku: row.sku,
                    name: row.name,
                    productType: row.productType,
                    supplyMode: row.supplyMode,
                    category: row.category,
                  })}
                />
              ),
            },
            { id: "grade", header: "Grade", cell: (row) => row.variants[0]?.grade ?? "—" },
            { id: "finish", header: "Finish", cell: (row) => row.variants[0]?.finish ?? "—" },
            { id: "width", header: "Width", cell: (row) => row.variants[0]?.widthMm?.toString() ?? "—" },
            { id: "length", header: "Length", cell: (row) => row.variants[0]?.lengthMm?.toString() ?? "—" },
            { id: "unit", header: "Default UOM", cell: (row) => row.baseUnit?.symbol ?? "—" },
            {
              id: "actions",
              header: "Action",
              headerClassName: "w-[120px] text-right",
              cellClassName: "text-right",
              stopRowClick: true,
              cell: (row) => <CatalogProductRowActions id={row.id} />,
            },
          ]}
          rows={filteredCatalog}
          getRowKey={(row) => row.sku.toUpperCase()}
          getRowHref={(row) => `/products/catalog/${row.id}`}
          emptyTitle={query || business ? "No products match these filters" : "No product families yet"}
          emptyDetail={
            query || business
              ? "Clear filters to see the full catalog."
              : "Shared product catalog — one row per SKU across plants."
          }
        />
      ) : null}

      {tab === "categories" ? (
        <DataTable
          columns={[
            { id: "code", header: "Code", cell: (row) => row.code },
            { id: "name", header: "Name", cell: (row) => row.name },
            {
              id: "business",
              header: "Business",
              cell: (row) => <BusinessKindBadge kind={row.businessKind} />,
            },
            { id: "type", header: "Inventory type", cell: (row) => row.categoryType.replaceAll("_", " ") },
            { id: "form", header: "Form", cell: (row) => row.productForm ?? "—" },
            {
              id: "parent",
              header: "Parent",
              cell: (row) => (isBusinessRootCode(row.code) ? "—" : row.parent?.name ?? "—"),
            },
            { id: "status", header: "Status", cell: (row) => row.status },
            {
              id: "actions",
              header: "Action",
              headerClassName: "w-[120px] text-right",
              cellClassName: "text-right",
              stopRowClick: true,
              cell: (row) =>
                isBusinessRootCode(row.code) ? (
                  <span className="text-xs text-muted">Locked</span>
                ) : (
                  <CategoryRowActions
                    id={row.id}
                    canDelete={row._count.products === 0 && row._count.children === 0 && row._count.catalogProducts === 0}
                  />
                ),
            },
          ]}
          rows={filteredCategories}
          getRowKey={(row) => row.id}
          getRowHref={(row) => `/categories/${row.id}`}
          emptyTitle={query || business ? "No categories match these filters" : "No categories yet"}
          emptyDetail="Trading Products and Manufactured Products are the only top-level lines. Add subcategories under them."
        />
      ) : null}

      {tab === "grades" ? (
        <GradeMasterTable grades={grades} products={productPicker} />
      ) : null}

      {tab === "finishes" ? (
        <FinishMasterTable finishes={finishes} products={productPicker} />
      ) : null}

      {tab === "specs" ? (
        <SpecOptionsMasterTable initialItems={specOptions} />
      ) : null}

      {tab === "units" ? (
        <UnitMasterTable
          units={units.map((row) => ({
            id: row.id,
            symbol: row.symbol,
            name: row.name,
            unitType: row.unitType,
            isActive: row.isActive,
          }))}
        />
      ) : null}
    </DeskListShell>
  );
}
