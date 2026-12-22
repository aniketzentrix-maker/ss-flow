import {allocate} from "@/lib/inventory/measures";
import type { Prisma } from "@prisma/client";
import { Decimal } from "@prisma/client/runtime/library";
import { assertPlant, plantIdsForSession } from "@/lib/access";
import { allow } from "@/modules/shared/allow";
import { uuidv7 } from "@/lib/ids";
import { audit, postMovement, runCommand } from "@/lib/inventory/post";
import type { SessionUser } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { fromMilli, toMilli } from "@/lib/domain/qty";
import { normalizeUom } from "@/lib/domain/uom";

const TRANSFER_STATUSES = {
  draft: "draft",
  approved: "approved",
  in_transit: "in_transit",
  received: "received",
  cancelled: "cancelled",
} as const;

/**
 * Create a draft inter-factory stock transfer request
 */
export async function createInterFactoryTransfer(
  session: SessionUser,
  _input: {
    sourcePlantId: string;
    destinationPlantId: string;
    batchId: string;
    sourceLocationId: string;
    destLocationId: string;
    requestedQty: string;
    uom: string;
    notes?: string;
  },
  _key: string | null,
): Promise<{ id: string }> {
  allow(session, "inventory.move");
  // Single-entity mode: second plants remain in DB but cannot receive new work.
  throw new AppError(
    403,
    "FORBIDDEN",
    "Inter-factory transfers are disabled. Only the active plant is in operational scope.",
  );
}

/**
 * Approve and dispatch an inter-factory transfer
 */
export async function approveInterFactoryTransfer(
  session: SessionUser,
  input: { transferId: string; dispatchedQty: string },
  key: string | null,
) {
  allow(session, "inventory.move");

  return runCommand({
    userId: session.userId,
    route: "inventory.inter_factory_transfer.approve",
    key,
    run: async (tx) => {
      const transfer = await tx.stockTransfer.findUnique({
        where: { id: input.transferId },
        include: { batch: true, sourceLocation: true },
      });

      if (!transfer) {
        throw new AppError(404, "NOT_FOUND", "Transfer not found.");
      }

      if (transfer.status !== TRANSFER_STATUSES.draft) {
        throw new AppError(409, "INVALID_STATE", "Only draft transfers can be approved.");
      }

      // User must have access to source plant
      assertPlant(session, transfer.sourcePlantId);

      // Validate dispatched quantity
      const dispatched = toMilli(input.dispatchedQty);
      const requested = toMilli(transfer.requestedQty.toString());
      if (dispatched > requested) {
        throw new AppError(409, "VALIDATION", "Dispatched quantity cannot exceed requested quantity.");
      }

      // Check available stock again (might have changed since draft)
      const balance = await tx.stockBalance.findUnique({
        where: { batchId_locationId: { batchId: transfer.batchId, locationId: transfer.sourceLocationId } },
      });
      if (!balance) {
        throw new AppError(404, "NOT_FOUND", "Stock balance not found.");
      }

      const available = toMilli(balance.availableQty.toString());
      if (dispatched > available) {
        throw new AppError(409, "INSUFFICIENT_STOCK", `Available stock is ${balance.availableQty} ${transfer.uom}, cannot dispatch ${input.dispatchedQty}.`);
      }

      // Carry lot valuation through transit.
      const debit=await postMovement(tx, {
        plantId: transfer.sourcePlantId,
        batchId: transfer.batchId,
        locationId: transfer.sourceLocationId,
        type: "inter_factory_dispatch_out",
        qty: input.dispatchedQty,
        uom: transfer.uom,
        reason: `Transfer ${transfer.id}`,
        referenceType: "stock_transfer",
        referenceId: transfer.id,
        performedBy: session.userId,
      });

      await postMovement(tx, {
        plantId: transfer.sourcePlantId,
        batchId: transfer.batchId,
        locationId: transfer.sourceLocationId,
        type: "inter_factory_dispatch_in",weightKg:debit.weightKg,movementValue:debit.movementValue,
        qty: input.dispatchedQty,
        uom: transfer.uom,
        reason: `Transfer ${transfer.id}`,
        referenceType: "stock_transfer",
        referenceId: transfer.id,
        performedBy: session.userId,
      });

      // Update transfer status
      await tx.stockTransfer.update({
        where: { id: transfer.id },
        data: {
          status: TRANSFER_STATUSES.in_transit,
          dispatchedQty: input.dispatchedQty,
          approvedBy: session.userId,
          approvedAt: new Date(),
          dispatchedBy: session.userId,
          dispatchedAt: new Date(),
        },
      });

      await audit(tx, {
        userId: session.userId,
        action: "transfer.approve",
        resource: "stock_transfer",
        resourceId: transfer.id,
        reason: `Dispatched ${input.dispatchedQty} ${transfer.uom}`,
      });

      return { id: transfer.id };
    },
  });
}

/**
 * Receive an inter-factory transfer at destination
 */
export async function receiveInterFactoryTransfer(
  session: SessionUser,
  input: {
    transferId: string;
    receivedQty: string;
    rejectedQty?: string;
    notes?: string;
  },
  key: string | null,
) {
  allow(session, "inventory.move");

  return runCommand({
    userId: session.userId,
    route: "inventory.inter_factory_transfer.receive",
    key,
    run: async (tx) => {
      const transfer = await tx.stockTransfer.findUnique({
        where: { id: input.transferId },
        include: { batch: { include: { material: true } }, destLocation: true },
      });

      if (!transfer) {
        throw new AppError(404, "NOT_FOUND", "Transfer not found.");
      }

      if (transfer.status !== TRANSFER_STATUSES.in_transit) {
        throw new AppError(409, "INVALID_STATE", "Only in-transit transfers can be received.");
      }

      // User must have access to destination plant
      assertPlant(session, transfer.destinationPlantId);

      const received = toMilli(input.receivedQty);
      const rejectedQtyText = input.rejectedQty && input.rejectedQty !== "" ? input.rejectedQty : "0";
      const rejected = toMilli(rejectedQtyText);
      const dispatched = toMilli(transfer.dispatchedQty.toString());

      // Validate received + rejected = dispatched
      if (received + rejected !== dispatched) {
        throw new AppError(409, "VALIDATION", "Received + rejected quantity must equal dispatched quantity.");
      }

      const destMaterial = await tx.materialMaster.findFirst({
        where: { plantId: transfer.destinationPlantId, code: transfer.batch.material.code },
      });
      const destMaterialId = destMaterial?.id ?? transfer.batch.materialId;

      const debit=await postMovement(tx, {
        plantId: transfer.sourcePlantId,
        batchId: transfer.batchId,
        locationId: transfer.sourceLocationId,
        type: "inter_factory_receive_out",
        qty: fromMilli(dispatched),
        uom: transfer.uom,
        reason: `Transfer ${transfer.id}`,
        referenceType: "stock_transfer",
        referenceId: transfer.id,
        performedBy: session.userId,
      });

      const portions=[new Decimal(input.receivedQty),new Decimal(rejectedQtyText)];
      const costs=debit.movementValue?allocate(new Decimal(debit.movementValue),portions,6):[];
      const weights=debit.weightKg?allocate(new Decimal(debit.weightKg),portions,3):[];
      const destBatch = await tx.materialBatch.create({
        data: {
          id: uuidv7(),
          plantId: transfer.destinationPlantId,
          materialId: destMaterialId,
          locationId: transfer.destLocationId,
          batchNo: transfer.batch.batchNo,
          supplierBatchNo: transfer.batch.supplierBatchNo,
          heatNo: transfer.batch.heatNo,
          grade: transfer.batch.grade?.toString(),
          thickness: transfer.batch.thickness,
          width: transfer.batch.width,
          length: transfer.batch.length,
          diameter: transfer.batch.diameter,
          finish: transfer.batch.finish,
          lotValue:debit.movementValue,actualWeightKg:debit.weightKg,weight: debit.weightKg ?? new Decimal(input.receivedQty),
          specs: transfer.batch.specs as Prisma.InputJsonObject,
          qualityStatus: received > 0n ? "pending" : "rejected",
          supplierId: transfer.batch.supplierId,
        },
      });

      if (received > 0n) {
        await postMovement(tx, {
          plantId: transfer.destinationPlantId,
          batchId: destBatch.id,
          locationId: transfer.destLocationId,
          type: "receipt",movementValue:costs[0]?.toFixed(6),weightKg:weights[0]?.toFixed(3),
          qty: input.receivedQty,
          uom: transfer.uom,
          reason: `Transfer ${transfer.id}`,
          referenceType: "stock_transfer",
          referenceId: transfer.id,
          performedBy: session.userId,
        });
        await tx.qcInspection.create({
          data: {
            id: uuidv7(),
            plantId: transfer.destinationPlantId,
            kind: "incoming",
            batchId: destBatch.id,
            status: "pending",
          },
        });
      }

      if (rejected > 0n) {
        await postMovement(tx, {
          plantId: transfer.destinationPlantId,
          batchId: destBatch.id,
          locationId: transfer.destLocationId,
          type: "receipt_reject",movementValue:costs[1]?.toFixed(6),weightKg:weights[1]?.toFixed(3),
          qty: rejectedQtyText,
          uom: transfer.uom,
          reason: input.notes ?? `Transfer ${transfer.id}`,
          referenceType: "stock_transfer",
          referenceId: transfer.id,
          performedBy: session.userId,
        });
      }

      // Update source transfer status
      await tx.stockTransfer.update({
        where: { id: transfer.id },
        data: {
          status: TRANSFER_STATUSES.received,
          receivedQty: input.receivedQty,
          rejectedQty: input.rejectedQty ?? "0",
          receivedBy: session.userId,
          receivedAt: new Date(),
        },
      });

      await audit(tx, {
        userId: session.userId,
        action: "transfer.receive",
        resource: "stock_transfer",
        resourceId: transfer.id,
        reason: input.notes,
      });

      return { id: transfer.id, destBatchId: destBatch.id };
    },
  });
}

/**
 * Cancel a draft transfer
 */
export async function cancelInterFactoryTransfer(
  session: SessionUser,
  input: { transferId: string; reason?: string },
  key: string | null,
) {
  allow(session, "inventory.move");

  return runCommand({
    userId: session.userId,
    route: "inventory.inter_factory_transfer.cancel",
    key,
    run: async (tx) => {
      const transfer = await tx.stockTransfer.findUnique({
        where: { id: input.transferId },
      });

      if (!transfer) {
        throw new AppError(404, "NOT_FOUND", "Transfer not found.");
      }

      if (transfer.status !== TRANSFER_STATUSES.draft) {
        throw new AppError(409, "INVALID_STATE", "Only draft transfers can be cancelled.");
      }

      // User must have access to source plant
      assertPlant(session, transfer.sourcePlantId);

      await tx.stockTransfer.update({
        where: { id: transfer.id },
        data: {
          status: TRANSFER_STATUSES.cancelled,
          cancelledBy: session.userId,
          cancelledAt: new Date(),
        },
      });

      await audit(tx, {
        userId: session.userId,
        action: "transfer.cancel",
        resource: "stock_transfer",
        resourceId: transfer.id,
        reason: input.reason,
      });

      return { id: transfer.id };
    },
  });
}
