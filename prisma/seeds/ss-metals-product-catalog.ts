import { prisma } from "../../src/db";
import { BUSINESS_ROOTS } from "../../src/lib/domain/business-categories";
import { legacyCategoryFromProductType } from "../../src/lib/domain/master-entities";
import { uuidv7 } from "../../src/lib/ids";

const products = [
  {"sku":"SSM-TRD-COIL","name":"Coil","kind":"trading","unit":"KG","shape":"coil"},
  {"sku":"SSM-TRD-SHEET","name":"Sheet","kind":"trading","unit":"KG","shape":"sheet"},
  {"sku":"SSM-TRD-ROD","name":"Rod","kind":"trading","unit":"KG","shape":"round_wire_rod"},
  {"sku":"SSM-TRD-WIRE","name":"Wire","kind":"trading","unit":"KG","shape":"wire"},
  {"sku":"SSM-MFG-LASER-FARMA","name":"Laser Cut Farma","kind":"manufactured","unit":"PCS","shape":"laser_cut_component"},
  {"sku":"SSM-MFG-CIRCLE","name":"Circle","kind":"manufactured","unit":"PCS","shape":"circle_blank"},
  {"sku":"SSM-MFG-SEMI-FINISH-UTENSILS","name":"Semi Finish Utensils","kind":"manufactured","unit":"PCS","shape":"semi_finished_utensil"},
  {"sku":"SSM-MFG-FARMA","name":"Farma","kind":"manufactured","unit":"PCS","shape":"utensil_farma_component"},
] as const;

async function main() {
  const plants = await prisma.plant.findMany({ select: { id: true } });
  for (const { id: plantId } of plants) {
    await prisma.$transaction(async tx => {
      for (const { sku, name, kind, unit, shape } of products) {
        const existing = await tx.product.findFirst({
          where: { plantId, OR: [{ sku }, { name: { equals: name, mode: "insensitive" } }] },
        });
        if (existing) continue;
        const category = await tx.productCategory.findFirstOrThrow({
          where: { plantId, code: BUSINESS_ROOTS[kind].code, parentId: null },
        });
        const base = await tx.unitOfMeasure.findFirstOrThrow({ where: { plantId, symbol: unit, isActive: true } });
        const productType = kind === "trading" ? "raw_material" : "finished";
        const common = { plantId, name, categoryId: category.id, productType };
        const product = await tx.product.create({ data: {
          ...common, id: uuidv7(), sku, baseUnitId: base.id,
          supplyMode: kind === "trading" ? "purchased" : "manufactured",
        } });
        await tx.productUom.create({ data: { id: uuidv7(), plantId, productId: product.id, unitId: base.id, isDefault: true } });
        await tx.materialMaster.create({ data: {
          ...common, id: uuidv7(), code: sku, category: legacyCategoryFromProductType(productType),
          shape, uom: unit, taxRate: product.gstPercent, purchaseAllowed: kind === "trading",
          manufacturingAllowed: kind === "manufactured", salesAllowed: true, batchTracking: true, specs: {},
        } });
      }
    }, { timeout: 60000 });
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
