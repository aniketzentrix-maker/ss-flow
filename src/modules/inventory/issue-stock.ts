import type { Prisma } from "@prisma/client";
import { RECEIPT_STATUSES } from "@/modules/procurement/domain";

export function issueStockWhere(plantId: string, materialIds: string[]): Prisma.StockBalanceWhereInput {
  return {
    plantId,
    availableQty: { gt: 0 },
    location: { warehouse: { plantId } },
    batch: {
      plantId,
      materialId: { in: materialIds },
      qualityStatus: "pass",
      receiptItems: {
        some: {
          acceptedQty: { gt: 0 },
          receipt: {
            plantId,
            status: RECEIPT_STATUSES.posted,
            order: { plantId, status: { not: "deleted" } },
          },
        },
      },
    },
  };
}
