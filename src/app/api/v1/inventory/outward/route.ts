import { catalogStock } from "@/modules/masters/catalog-stock";
import { issueStockWhere } from "@/modules/inventory/issue-stock";
import { z } from "zod";
import { action } from "@/lib/action";
import { primaryPlant } from "@/lib/access";
import { AppError } from "@/lib/errors";
import { audit, postMovement, runCommand } from "@/lib/inventory/post";

const schema = z.object({
  balanceId: z.string().uuid(),
  qty: z.string().trim().regex(/^\d{1,15}(\.\d{1,3})?$/).refine(value => Number(value) > 0),
  destination: z.enum(["Production", "Customer", "Other"]),
  remarks: z.string().trim().max(500).optional(),
});

export const POST = action("inventory.move", schema, async (session, input, key) => {
  if(input.destination==="Production") throw new AppError(409,"WORK_ORDER_REQUIRED","Issue from Stock Out against a work order.");
  const plantId = primaryPlant(session);
  const catalog = await catalogStock([plantId]);
  return runCommand({
    userId: session.userId, route: "inventory.stock_out", key,
    run: async tx => {
      const balance = await tx.stockBalance.findFirst({
        where: {
          ...issueStockWhere(plantId, catalog.ids()),
          id: input.balanceId,
        },
      });
      if (!balance) throw new AppError(404, "NOT_FOUND", "This batch is unavailable for issue.");
      const { ledgerId } = await postMovement(tx, {
        plantId, batchId: balance.batchId, locationId: balance.locationId, uom: balance.uom,
        type: "stock_out", qty: input.qty, referenceType: input.destination,
        reason: input.remarks || undefined, performedBy: session.userId,
      });
      await audit(tx, {
        userId: session.userId, action: "inventory.stock_out", resource: "stock_ledger",
        resourceId: ledgerId, payload: { ...input, batchId: balance.batchId, plantId },
      });
      return { id: ledgerId };
    },
  });
});
