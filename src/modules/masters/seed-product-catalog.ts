import { legacyCategoryFromProductType } from "@/lib/domain/master-entities";
import { prisma } from "@/db";
import { uuidv7 } from "@/lib/ids";

type UnitSeed = { symbol: string; name: string; unitType: string };

const DEFAULT_UNITS: UnitSeed[] = [
  { symbol: "KG", name: "Kilogram", unitType: "weight" },
  { symbol: "MT", name: "Metric Tonnes", unitType: "weight" },
  { symbol: "PCS", name: "Piece", unitType: "count" },
  { symbol: "M", name: "Meter", unitType: "length" },
];

/** SS-Metals starter categories and product families (not separate tables per SKU). */
const CATALOG: {
  category: { code: string; name: string; categoryType: string; productForm?: string };
  products: { sku: string; name: string; productType: string; supplyMode: string; unitSymbol: string }[];
}[] = [
  {
    category: { code: "STEEL-STOCK", name: "Steel Stock", categoryType: "raw_material" },
    products: [
      { sku: "COIL", name: "Coil", productType: "raw_material", supplyMode: "purchased", unitSymbol: "KG" },
      { sku: "SHEET", name: "Sheet", productType: "raw_material", supplyMode: "purchased", unitSymbol: "KG" },
      { sku: "WIRE", name: "Wire", productType: "raw_material", supplyMode: "purchased", unitSymbol: "KG" },
      { sku: "ROD", name: "Rod", productType: "raw_material", supplyMode: "purchased", unitSymbol: "KG" },
      { sku: "PIPE", name: "Pipe", productType: "raw_material", supplyMode: "purchased", unitSymbol: "KG" },
    ],
  },
  {
    category: { code: "SEMI-FG", name: "Semi-Finished", categoryType: "wip" },
    products: [
      { sku: "CIRCLE", name: "Circle", productType: "semi_finished", supplyMode: "both", unitSymbol: "PCS" },
      { sku: "BLANK", name: "Blank", productType: "semi_finished", supplyMode: "both", unitSymbol: "PCS" },
      { sku: "FARMA", name: "Farma Design", productType: "semi_finished", supplyMode: "both", unitSymbol: "PCS" },
    ],
  },
  {
    category: { code: "FG-UTENSILS", name: "Finished Goods", categoryType: "finished_goods", productForm: "utensil" },
    products: [{ sku: "UTENSILS", name: "Utensils", productType: "finished", supplyMode: "manufactured", unitSymbol: "PCS" }],
  },
];

export async function seedUnits(plantId: string) {
  const ids = new Map<string, string>();
  for (const unit of DEFAULT_UNITS) {
    const row = await prisma.unitOfMeasure.upsert({
      where: { plantId_symbol: { plantId, symbol: unit.symbol } },
      update: { name: unit.name, unitType: unit.unitType, isActive: true },
      create: { id: uuidv7(), plantId, name: unit.name, symbol: unit.symbol, unitType: unit.unitType },
    });
    ids.set(unit.symbol, row.id);
  }
  return ids;
}

export async function seedProductCatalog(plantId: string) {
  const unitIds = await seedUnits(plantId);
  for (const block of CATALOG) {
    const category = await prisma.productCategory.upsert({
      where: { plantId_code: { plantId, code: block.category.code } },
      update: { name: block.category.name, categoryType: block.category.categoryType, status: "active" },
      create: {
        id: uuidv7(),
        plantId,
        code: block.category.code,
        name: block.category.name,
        categoryType: block.category.categoryType,
        productForm: block.category.productForm ?? null,
        status: "active",
      },
    });
    for (const p of block.products) {
      const baseUnitId = unitIds.get(p.unitSymbol)!;
      await prisma.product.upsert({
        where: { plantId_sku: { plantId, sku: p.sku } },
        update: {
          name: p.name,
          categoryId: category.id,
          productType: p.productType,
          supplyMode: p.supplyMode,
          baseUnitId,
          isActive: true,
        },
        create: {
          id: uuidv7(),
          plantId,
          sku: p.sku,
          name: p.name,
          categoryId: category.id,
          productType: p.productType,
          supplyMode: p.supplyMode,
          baseUnitId,
          trackInventory: true,
        },
      });
    }
  }
}

/** Give seeded products a stock record without changing existing stock. */
export async function linkLegacyMaterialsToCatalog(plantId: string) {
  const products = await prisma.product.findMany({ where: { plantId, isActive: true }, include: { baseUnit: true } });
  for (const product of products) {
    await prisma.materialMaster.upsert({
      where: { plantId_code: { plantId, code: product.sku } },
      update: {},
      create: {
        id: uuidv7(), plantId, code: product.sku, name: product.name, shape: product.name.toLowerCase(),
        categoryId: product.categoryId, category: legacyCategoryFromProductType(product.productType === "raw_material" || product.productType === "semi_finished" || product.productType === "consumable" ? product.productType : "finished"), productType: product.productType,
        uom: product.baseUnit?.symbol || "KG", taxRate: product.gstPercent, salesAllowed: true,
        purchaseAllowed: product.supplyMode !== "manufactured", manufacturingAllowed: product.supplyMode !== "purchased",
        active: true, batchTracking: true, specs: {},
      },
    });
  }
}
