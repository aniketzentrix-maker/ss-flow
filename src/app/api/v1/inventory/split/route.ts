import { allocate } from "@/lib/inventory/measures";
import { Decimal } from "@prisma/client/runtime/library";
import { action } from "@/lib/action";
import { primaryPlant } from "@/lib/access";
import { AppError } from "@/lib/errors";
import { uuidv7 } from "@/lib/ids";
import { toMilli } from "@/lib/domain/qty";
import { audit, nextNumber, postMovement, runCommand } from "@/lib/inventory/post";
import { splitSchema } from "@/modules/inventory/split";

export const POST = action("inventory.move", splitSchema, async (session, input, key) => {
  const plantId = primaryPlant(session);
  const userId = session.userId;
  const { batchId, locationId, reason } = input;
  return runCommand({ userId, route: "inventory.split", key, run: async tx => {
    const balance = await tx.stockBalance.findFirst({
      where: { batchId, locationId, plantId, uom: "KG", location: { warehouse: { plantId } },
        batch: { plantId, qualityStatus: "pass", material: { uom: "KG" } } },
      include: { batch: true },
    });
    if (!balance) throw new AppError(409, "INVALID_STATE", "Select an inspected KG batch at this location.");
    const parent = balance.batch;
    const referenceId = uuidv7();
    const common = { plantId, locationId, performedBy: userId, uom: "KG", referenceId, referenceType: "batch_split", reason };
    const debit = await postMovement(tx, { ...common, batchId, type: "split_out", qty: input.input });
    if (toMilli(input.scrap)) await postMovement(tx, { ...common, batchId, type: "scrap", qty: input.scrap });
    const children: string[] = [];
    const costs = debit.movementValue ? allocate(new Decimal(debit.movementValue),input.outputs.map(o=>new Decimal(o.kg)),6) : [];
    for (const [i,row] of input.outputs.entries()) {
      const id = uuidv7();
      const batchNo = await nextNumber(tx, plantId, "BATCH");
      await tx.materialBatch.create({ data: {
        id, plantId, batchNo, locationId, materialId: parent.materialId,
        supplierId: parent.supplierId, supplierBatchNo: parent.supplierBatchNo,
        heatNo: parent.heatNo, grade: parent.grade, finish: parent.finish,
        thickness: parent.thickness, diameter: parent.diameter, coating: parent.coating,
        width: row.width || parent.width, length: row.length || parent.length,
        weight: row.kg, actualWeightKg: row.kg, receivedQty: row.kg, receivedUom: "KG",
        lotValue:costs[i],lotKind:"split",qualityStatus: "pending",
      } });
      await tx.batchLink.create({ data: { id: uuidv7(), parentBatchId: batchId, childBatchId: id,
        qty: row.kg, uom: "KG", linkType: "split" } });
      await postMovement(tx, { ...common, batchId: id, type: "split_in", movementValue:costs[i]?.toFixed(6), qty: row.kg });
      await tx.qcInspection.create({ data: { id: uuidv7(), plantId, batchId: id, kind: "incoming", status: "pending" } });
      children.push(batchNo);
    }
    await audit(tx, { userId, action: "inventory.split", resource: "material_batch", resourceId: batchId,
      reason, payload: { ...input, referenceId, children } });
    return { referenceId, children };
  } });
});
