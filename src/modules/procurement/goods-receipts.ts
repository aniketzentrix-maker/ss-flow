import { weighReceipt, type Weighing } from "./weighing";
import type { Prisma } from "@prisma/client";
import { Decimal } from "@prisma/client/runtime/library";
import { primaryPlant } from "@/lib/access";
import { setLocalPgSchema } from "@/lib/db/pg-schema";
import { fromMilli, toMilli } from "@/lib/domain/qty";
import { convertQuantity, isMassUom, normalizeUom } from "@/lib/domain/uom";
import { applyMovement, emptyBuckets } from "@/lib/domain/buckets";
import { uuidv7 } from "@/lib/ids";
import {
  addDaily,
  audit,
  COMMAND_TX_OPTS,
  runCommand,
} from "@/lib/inventory/post";
import type { SessionUser } from "@/lib/auth/session";
import { hasPermission } from "@/lib/rbac/authz";
import { AppError } from "@/lib/errors";
import {
  RECEIPT_STATUSES,
  RECEIVABLE_PO_STATUSES,
  assertSameUom,
  assertWithinOutstanding,
  derivePoReceiptStatus,
  outstandingMilli,
  receiptLineTotals,
} from "./domain";

function allowReceive(session: SessionUser) {
  if (!hasPermission(session, "inventory.receive") && !hasPermission(session, "purchase.manage")) {
    throw new AppError(403, "FORBIDDEN", "You do not have access to this action.");
  }
}

type Tx = Prisma.TransactionClient;

type ReceiptHeader = {
  invoiceNo?: string;
  invoiceDate?: string;
  challanNo?: string;
  freight?: string;
  handling?: string;
  otherCharges?: string;
};

type BatchDetails = Weighing & {
  internalBatchNo?: string;
  innerDiameter?: string;
  outerDiameter?: string;
};

type ReceiptLineInput = BatchDetails & {
  orderItemId: string;
  deliveredQty: string;
  acceptedQty: string;
  rejectedQty?: string;
  uom?: string;
  heatNo?: string;
  batchNo?: string;
  actualWeight?: string;
  grade?: string;
  thickness?: string;
  width?: string;
  length?: string;
  diameter?: string;
  finish?: string;
  inspectionStatus?: string;
  rejectionReason?: string;
};

async function lockPurchaseOrder(tx: Tx, orderId: string) {
  await setLocalPgSchema(tx);
  await tx.$executeRaw`SELECT id FROM purchase_orders WHERE id = ${orderId}::uuid FOR UPDATE`;
}

async function pendingAcceptedOnOrder(tx: Tx, orderId: string, excludeReceiptId?: string) {
  const drafts = await tx.goodsReceipt.findMany({
    where: {
      orderId,
      status: RECEIPT_STATUSES.draft,
      ...(excludeReceiptId ? { id: { not: excludeReceiptId } } : {}),
    },
    include: { items: true },
  });
  const map = new Map<string, bigint>();
  for (const receipt of drafts) {
    for (const item of receipt.items) {
      map.set(
        item.orderItemId,
        (map.get(item.orderItemId) ?? 0n) + toMilli(item.acceptedQty.toString()),
      );
    }
  }
  return map;
}

function inspectionForLine(accepted: bigint, rejected: bigint, input?: string) {
  if (input) return input;
  if (rejected > 0n && accepted > 0n) return "partial";
  if (rejected > 0n) return "rejected";
  if (accepted > 0n) return "accepted";
  return "pending";
}

function nonEmpty(value?: string | null | Decimal) {
  if (value == null) return undefined;
  const str = typeof value === "object" ? value.toString() : value;
  return str?.trim() ? str.trim() : undefined;
}

async function createGoodsReceiptInTx(
  tx: Tx,
  session: SessionUser,
  plantId: string,
  input: ReceiptHeader & {
    orderId: string;
    locationId: string;
    notes?: string;
    lines: ReceiptLineInput[];
  },
) {
  await lockPurchaseOrder(tx, input.orderId);
  const order = await tx.purchaseOrder.findFirst({
    where: { id: input.orderId, plantId },
    include: { items: { include: { material: true } } },
  });
  if (!order) throw new AppError(404, "NOT_FOUND", "Purchase order was not found.");
  if (!RECEIVABLE_PO_STATUSES.includes(order.status as (typeof RECEIVABLE_PO_STATUSES)[number])) {
    throw new AppError(409, "INVALID_STATE", "Receive against a sent or approved order.");
  }
  const location = await tx.storageLocation.findFirst({
    where: { id: input.locationId, warehouse: { plantId } },
  });
  if (!location) throw new AppError(404, "NOT_FOUND", "Location was not found.");
  const pending = await pendingAcceptedOnOrder(tx, order.id);
  // A single sequence per plant keeps the yearless stock ID unique across years.
  const sequence = { plantId, prefix: "STK", year: 0 };
  const counter = await tx.numberSequence.upsert({
    where: { plantId_prefix_year: sequence },
    create: { ...sequence, value: 1 },
    update: { value: { increment: 1 } },
  });
  const number = "#STK-" + String(counter.value).padStart(4, "0");
  const receipt = await tx.goodsReceipt.create({
    data: {
      id: uuidv7(),
      plantId,
      intendedPlantId: order.plantId,
      orderId: order.id,
      number,
      status: RECEIPT_STATUSES.draft,
      receivedAt: new Date(),
      invoiceNo: input.invoiceNo || null,
      invoiceDate: input.invoiceDate ? new Date(input.invoiceDate) : null,
      challanNo: input.challanNo || null,
      freight: input.freight || null,
      handling: input.handling || null,
      otherCharges: input.otherCharges || null,
      receivedBy: session.userId,
      notes: input.notes,
    },
  });

  // Audit factory mismatch if receiving plant differs from PO's intended plant
  if (plantId !== order.plantId) {
    await audit(tx, {
      userId: session.userId,
      action: "grn.factory_mismatch",
      resource: "goods_receipt",
      resourceId: receipt.id,
      reason: `PO ${order.number} intended for plant ${order.plantId} but received at plant ${plantId}`,
      payload: {
        intendedPlantId: order.plantId,
        receivingPlantId: plantId,
        poNumber: order.number,
        grnNumber: number,
      },
    });
  }
  const lines: Prisma.GoodsReceiptItemCreateManyInput[] = [];
  for (const line of input.lines) {
    const totals = receiptLineTotals({
      delivered: line.deliveredQty,
      accepted: line.acceptedQty,
      rejected: line.rejectedQty ?? "0",
    });
    if (totals.error === "DELIVERED_REQUIRED") continue;
    if (totals.error) {
      throw new AppError(400, "VALIDATION", "Delivered quantity must equal accepted plus rejected.");
    }
    const item = order.items.find((row) => row.id === line.orderItemId);
    if (!item) {
      throw new AppError(400, "VALIDATION", "A receipt line does not belong to this order.");
    }
    const uom = line.uom ?? item.uom;
    const uomCheck = assertSameUom(item.uom, uom);
    if (uomCheck.error) {
      throw new AppError(409, "UOM_MISMATCH", "Receipt unit must match the purchase order line.");
    }
    if (convertQuantity("1", uom, item.material.uom) === null) {
      throw new AppError(409, "UOM_MISMATCH", `Receipt unit ${uom} cannot be converted to material unit ${item.material.uom}.`);
    }
    const outstanding = outstandingMilli(item.qty.toString(), item.receivedQty.toString());
    const reserved = pending.get(item.id) ?? 0n;
    const open = outstanding - reserved;
    if (assertWithinOutstanding(totals.delivered, open).error) {
      throw new AppError(409, "OVER_RECEIPT", "Received quantity across batches exceeds the remaining order quantity.");
    }
    pending.set(item.id, reserved + totals.delivered);
    lines.push({
      id: uuidv7(),
      receiptId: receipt.id,
      orderItemId: item.id,
      locationId: location.id,
      deliveredQty: line.deliveredQty,
      acceptedQty: line.acceptedQty,
      rejectedQty: line.rejectedQty ?? "0",
      qty: line.acceptedQty,
      uom,
      ...weighReceipt(line),
      internalBatchNo: line.internalBatchNo || null,
      innerDiameter: line.innerDiameter || null,
      outerDiameter: line.outerDiameter || null,
      heatNo: line.heatNo,
      batchNo: line.batchNo ?? "",
      grade: nonEmpty(line.grade) ?? item.grade,
      thickness: nonEmpty(line.thickness) ?? item.thickness,
      width: nonEmpty(line.width) ?? item.width,
      length: nonEmpty(line.length) ?? item.length,
      diameter: nonEmpty(line.diameter) ?? item.diameter,
      finish: nonEmpty(line.finish) ?? item.finish,
      inspectionStatus: inspectionForLine(totals.accepted, totals.rejected, line.inspectionStatus),
      rejectionReason: line.rejectionReason,
    });
  }
  if (!lines.length) {
    throw new AppError(400, "VALIDATION", "Add at least one receipt line with delivered quantity.");
  }
  const saved = await tx.goodsReceiptItem.createManyAndReturn({ data: lines });
  const itemsById = new Map(order.items.map(item => [item.id, item]));
  return {
    ...receipt, order,
    items: saved.map(line => ({ ...line, orderItem: itemsById.get(line.orderItemId)! })),
  };
}

async function postGoodsReceiptInTx(tx: Tx, session: SessionUser, plantId: string, receiptId: string) {
  const receipt = await tx.goodsReceipt.findFirst({
    where: { id: receiptId, plantId },
    include: {
      items: { include: { orderItem: { include: { material: true } } } },
      order: true,
    },
  });
  if (!receipt) throw new AppError(404, "NOT_FOUND", "Goods receipt was not found.");
  if (receipt.status === RECEIPT_STATUSES.posted) {
    throw new AppError(409, "ALREADY_POSTED", "This receipt has already been posted.");
  }
  if (receipt.status !== RECEIPT_STATUSES.draft) {
    throw new AppError(409, "INVALID_STATE", "Only draft receipts can be posted.");
  }
  await lockPurchaseOrder(tx, receipt.orderId);
  const currentOrder = await tx.purchaseOrder.findUniqueOrThrow({ where: { id: receipt.orderId }, select: { status: true, items: { select: { id: true, qty: true, receivedQty: true } } } });
  if (!RECEIVABLE_PO_STATUSES.some(status => status === currentOrder.status)) {
    throw new AppError(409, "INVALID_STATE", "This order must be approved and open before posting goods.");
  }
  const existingLedger = await tx.stockLedger.findFirst({
    where: { referenceId: receipt.id, referenceType: "goods_receipt" },
  });
  if (existingLedger) {
    throw new AppError(409, "ALREADY_POSTED", "Stock movements already exist for this receipt.");
  }
  return postLockedReceipt(tx, session, plantId, receipt, currentOrder.items);
}

// Direct Stock In already holds the PO lock and owns a new, unposted receipt.
// Only previously saved drafts need the additional reads and duplicate-post checks.
async function postLockedReceipt(
  tx: Tx, session: SessionUser, plantId: string,
  receipt: Omit<Awaited<ReturnType<typeof createGoodsReceiptInTx>>, "order"> & { order: { supplierId: string } },
  orderItems: { id: string; qty: Decimal; receivedQty: Decimal }[],
) {
  const remaining = new Map(orderItems.map(item => [
    item.id, outstandingMilli(item.qty.toString(), item.receivedQty.toString()),
  ]));
  const autoCount = receipt.items.filter(line => !line.internalBatchNo).length;
  const year = new Date().getFullYear();
  let batchIndex = 0;
  if (autoCount) {
    const sequence = { plantId, prefix: "BATCH", year };
    const counter = await tx.numberSequence.upsert({
      where: { plantId_prefix_year: sequence },
      create: { ...sequence, value: autoCount },
      update: { value: { increment: autoCount } },
    });
    batchIndex = counter.value - autoCount;
  }
  const batches: Prisma.MaterialBatchCreateManyInput[] = [];
  const balances: Prisma.StockBalanceCreateManyInput[] = [];
  const movements: Prisma.StockLedgerCreateManyInput[] = [];
  const links: { id: string; batchId: string; inspectionStatus: string }[] = [];
  const increments = new Map<string, { accepted: bigint; rejected: bigint }>();
  let receivedKg = 0n;
  for (const line of receipt.items) {
    const item = line.orderItem;
    const acceptedQty = toMilli(line.acceptedQty.toString());
    const rejectedQty = toMilli(line.rejectedQty.toString());
    if (acceptedQty + rejectedQty <= 0n) continue;
    const open = remaining.get(item.id) ?? 0n;
    const delivered = acceptedQty + rejectedQty;
    if (assertWithinOutstanding(delivered, open).error) {
      throw new AppError(409, "OVER_RECEIPT", "Received quantity across batches exceeds the remaining order quantity.");
    }
    remaining.set(item.id, open - delivered);
    const locationId = line.locationId;
    if (!locationId) throw new AppError(400, "VALIDATION", "Each line needs a storage location before posting.");
    const batchNo = line.internalBatchNo || "BATCH-" + year + "-" + String(++batchIndex).padStart(5, "0");
    const acceptedBase = convertQuantity(line.acceptedQty.toString(), line.uom, item.material.uom);
    const rejectedBase = convertQuantity(line.rejectedQty.toString(), line.uom, item.material.uom);
    if (acceptedBase === null || rejectedBase === null) {
      throw new AppError(409, "UOM_MISMATCH", `Receipt unit ${line.uom} cannot be converted to material unit ${item.material.uom}.`);
    }
    const actualWeightKg = nonEmpty(line.actualWeight) ?? (isMassUom(line.uom) ? convertQuantity(line.acceptedQty.toString(), line.uom, "KG") : null);
    const batchId = uuidv7();
    batches.push({
      id: batchId,
      plantId,
      materialId: item.materialId,
      locationId,
      batchNo,
      supplierBatchNo: line.batchNo || null,
      heatNo: line.heatNo,
      grade: nonEmpty(line.grade) ?? (item.grade ? item.grade.toString() : undefined),
      thickness: nonEmpty(line.thickness) ?? (item.thickness ? item.thickness.toString() : undefined),
      width: nonEmpty(line.width) ?? (item.width ? item.width.toString() : undefined),
      length: nonEmpty(line.length) ?? (item.length ? item.length.toString() : undefined),
      diameter: nonEmpty(line.diameter) ?? (item.diameter ? item.diameter.toString() : undefined),
      finish: nonEmpty(line.finish) ?? undefined,
      weight: actualWeightKg ?? "0",
      receivedQty: line.deliveredQty,
      receivedUom: line.uom,
      actualWeightKg,
      qualityStatus: acceptedQty > 0n ? "pass" : "rejected",
      supplierId: receipt.order.supplierId,
      specs: {
        ...(item.specs as Prisma.InputJsonObject),
        innerDiameter: line.innerDiameter?.toString(),
        outerDiameter: line.outerDiameter?.toString(),
      },
    });
    links.push({ id: line.id, batchId, inspectionStatus: inspectionForLine(acceptedQty, rejectedQty) });

    // These batch IDs are new to this transaction. Initialize each balance once,
    // using the same movement rules as the locked existing-balance path.
    const uom = normalizeUom(item.material.uom);
    let stock = emptyBuckets();
    const record = (type: "stock_in" | "receipt_reject", qty: string, reason: string) => {
      if (toMilli(qty) <= 0n) throw new AppError(400, "QTY_INVALID", "Quantity is too small for the stock unit.");
      stock = applyMovement(stock, type, toMilli(qty));
      movements.push({
        id: uuidv7(), plantId, batchId, locationId, movementType: type, qty, uom, reason,
        referenceType: "goods_receipt", referenceId: receipt.id, referenceLineId: line.id,
        performedBy: session.userId,
      });
    };
    if (acceptedQty > 0n) record("stock_in", acceptedBase, receipt.number);
    if (rejectedQty > 0n) record("receipt_reject", rejectedBase, line.rejectionReason ?? receipt.number);
    balances.push({
      id: uuidv7(), plantId, batchId, locationId, uom,
      availableQty: fromMilli(stock.available), rejectedQty: fromMilli(stock.rejected),
    });
    const prior = increments.get(item.id);
    increments.set(item.id, {
      accepted: (prior?.accepted ?? 0n) + acceptedQty,
      rejected: (prior?.rejected ?? 0n) + rejectedQty,
    });
    const kg = convertQuantity(acceptedBase, item.material.uom, "KG") ?? (acceptedQty > 0n ? actualWeightKg : null);
    if (kg !== null) receivedKg += toMilli(kg);
  }
  await tx.materialBatch.createMany({ data: batches });
  await tx.stockBalance.createMany({ data: balances });
  await tx.stockLedger.createMany({ data: movements });
  for (const { id, ...data } of links) {
    await tx.goodsReceiptItem.update({ where: { id }, data });
  }
  for (const [id, totals] of increments) {
    await tx.purchaseOrderItem.update({
      where: { id },
      data: {
        receivedQty: { increment: fromMilli(totals.accepted) },
        rejectedQty: { increment: fromMilli(totals.rejected) },
      },
    });
  }
  const nextStatus = derivePoReceiptStatus(orderItems.map(item => ({
    qty: item.qty.toString(),
    receivedQty: fromMilli(toMilli(item.receivedQty.toString()) + (increments.get(item.id)?.accepted ?? 0n)),
  })));
  await tx.purchaseOrder.update({
    where: { id: receipt.orderId },
    data: { status: nextStatus },
  });
  await tx.goodsReceipt.update({
    where: { id: receipt.id },
    data: {
      status: RECEIPT_STATUSES.posted,
      postedAt: new Date(),
      postedBy: session.userId,
    },
  });
  if (receivedKg > 0n) {
    await addDaily(tx, plantId, fromMilli(receivedKg), "0", "0");
  }

  // Log factory mismatch if receiving plant differs from PO's intended plant (only once on post)
  if (receipt.plantId !== receipt.intendedPlantId && receipt.intendedPlantId) {
    await audit(tx, {
      userId: session.userId,
      action: "grn.posted_factory_mismatch",
      resource: "goods_receipt",
      resourceId: receipt.id,
      reason: `GRN ${receipt.number} posted at plant ${receipt.plantId} but PO intended for plant ${receipt.intendedPlantId}`,
      payload: {
        intendedPlantId: receipt.intendedPlantId,
        receivingPlantId: receipt.plantId,
        grnNumber: receipt.number,
      },
    });
  }
  await audit(tx, {
    userId: session.userId,
    action: "purchase.receipt.post",
    resource: "goods_receipt",
    resourceId: receipt.id,
  });
  return { id: receipt.id, number: receipt.number, status: RECEIPT_STATUSES.posted };
}

function allowManage(session: SessionUser) {
  if (!hasPermission(session, "purchase.manage")) {
    throw new AppError(403, "FORBIDDEN", "You do not have access to this action.");
  }
}

export async function createGoodsReceipt(
  session: SessionUser,
  input: ReceiptHeader & {
    orderId: string;
    locationId: string;
    notes?: string;
    lines: ReceiptLineInput[];
  },
  key: string | null,
) {
  allowManage(session);
  const plantId = primaryPlant(session);
  return runCommand({
    userId: session.userId,
    route: "purchase.receipt.create",
    key,
    run: async (tx) => {
      const receipt = await createGoodsReceiptInTx(tx, session, plantId, input);
      await audit(tx, {
        userId: session.userId,
        action: "purchase.receipt.draft",
        resource: "goods_receipt",
        resourceId: receipt.id,
      });
      return { id: receipt.id, number: receipt.number, status: RECEIPT_STATUSES.draft };
    },
  });
}

export async function postGoodsReceipt(session: SessionUser, receiptId: string, key: string | null) {
  allowReceive(session);
  const plantId = primaryPlant(session);
  return runCommand({
    userId: session.userId,
    route: "purchase.receipt.post",
    key,
    run: async (tx) => postGoodsReceiptInTx(tx, session, plantId, receiptId),
  });
}

export async function receiveAndPostGoods(
  session: SessionUser,
  input: ReceiptHeader & {
    orderId: string;
    locationId: string;
    notes?: string;
    post?: boolean;
    lines: (BatchDetails & {
      orderItemId: string;
      qty?: string;
      deliveredQty?: string;
      acceptedQty?: string;
      rejectedQty?: string;
      uom?: string;
      heatNo?: string;
      batchNo?: string;
      actualWeight?: string;
      grade?: string;
      thickness?: string;
      width?: string;
      length?: string;
      diameter?: string;
      finish?: string;
      rejectionReason?: string;
    })[];
  },
  key: string | null,
) {
  allowManage(session);
  const plantId = primaryPlant(session);
  const mapped: ReceiptLineInput[] = input.lines.map((line) => {
    const delivered = line.deliveredQty ?? line.qty ?? "0";
    const accepted = line.acceptedQty ?? line.qty ?? "0";
    return {
      ...line,
      orderItemId: line.orderItemId,
      deliveredQty: delivered,
      acceptedQty: accepted,
      rejectedQty: line.rejectedQty ?? "0",
      uom: line.uom,
      heatNo: line.heatNo,
      batchNo: line.batchNo,
      actualWeight: line.actualWeight,
      grade: line.grade,
      thickness: line.thickness,
      width: line.width,
      length: line.length,
      diameter: line.diameter,
      finish: line.finish,
      rejectionReason: line.rejectionReason,
    };
  });
  const shouldPost = input.post !== false;
  if (shouldPost) allowReceive(session);
  return runCommand({
    userId: session.userId,
    txOpts: { ...COMMAND_TX_OPTS, timeout: 60_000 },
    route: shouldPost ? "purchase.receipt" : "purchase.receipt.create",
    key,
    run: async (tx) => {
      const receipt = await createGoodsReceiptInTx(tx, session, plantId, {
        ...input,
        orderId: input.orderId,
        locationId: input.locationId,
        notes: input.notes,
        lines: mapped,
      });
      if (!shouldPost) {
        await audit(tx, {
          userId: session.userId,
          action: "purchase.receipt.draft",
          resource: "goods_receipt",
          resourceId: receipt.id,
        });
        return { id: receipt.id, number: receipt.number, status: RECEIPT_STATUSES.draft };
      }
      return postLockedReceipt(tx, session, plantId, receipt, receipt.order.items);
    },
  });
}
