import { resolveStockId } from "@/modules/masters/catalog-base";
import { z } from "zod";
import { action } from "@/lib/action";
import { primaryPlant } from "@/lib/access";
import { uuidv7 } from "@/lib/ids";
import { audit, runCommand } from "@/lib/inventory/post";
import { AppError } from "@/lib/errors";

const schema = z.object({
  productId: z.string().uuid(),
  name: z.string().trim().min(1).max(100),
  operations: z.array(z.object({
    name: z.string().trim().min(1).max(100),
    machineType: z.string().trim().max(100),
  })).min(1).max(40),
});

export const POST = action("plant.manage", schema, async (session, input, key) => {
  const plantId = primaryPlant(session);
  const userId = session.userId;
  return runCommand({ userId, key, route: "production.routing", run: async tx => {
    const { name, operations } = input;
    const productId = await resolveStockId(tx, plantId, input.productId);
    const id = uuidv7();
    const product = await tx.materialMaster.findFirst({
      where: { id: productId, plantId, manufacturingAllowed: true },
    });
    if (!product) throw new AppError(404, "NOT_FOUND", "Manufactured product not found.");
    await tx.routingHeader.create({ data: {
      id, productId, plantId, name, active: false,
      operations: { create: operations.map((step, i) => ({
        id: uuidv7(), name: step.name, sequence: i + 1, machineType: step.machineType || null,
      })) },
    } });
    const updated = await tx.materialMaster.updateMany({
      where: { id: productId, plantId, defaultRoutingId: product.defaultRoutingId },
      data: { defaultRoutingId: id },
    });
    if (!updated.count) throw new AppError(409, "CONFLICT", "Routing changed. Reload before saving.");
    await tx.routingHeader.updateMany({ where: { plantId, productId, active: true }, data: { active: false } });
    await tx.routingHeader.update({ where: { id }, data: { active: true } });
    await audit(tx, { userId, action: "production.route.activate", resource: "routing_header", resourceId: id,
      payload: { ...input, previousId: product.defaultRoutingId } });
    return { id };
  } });
});
