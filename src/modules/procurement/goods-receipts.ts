import type { Prisma, PurchaseOrderItem } from "@prisma/client";
import { Decimal as D } from "@prisma/client/runtime/library";
import type { z } from "zod";
import type { receiptSchema } from "@/lib/schemas";
import { primaryPlant } from "@/lib/access";
import { setLocalPgSchema } from "@/lib/db/pg-schema";
import { convertQuantity, normalizeUom } from "@/lib/domain/uom";
import { AppError } from "@/lib/errors";
import { uuidv7 } from "@/lib/ids";
import { addDaily, audit, runCommand, nextNumber, postMovement } from "@/lib/inventory/post";
import { allocate } from "@/lib/inventory/measures";
import type { SessionUser } from "@/lib/auth/session";
import { hasPermission, requirePermission } from "@/lib/rbac/authz";
import { RECEIVABLE_PO_STATUSES } from "./domain";
import { weighReceipt } from "./weighing";

type Tx = Prisma.TransactionClient;
type Input = z.infer<typeof receiptSchema>;
type Line = Input["lines"][number];
const decimal = (value?: string | D | null) => new D(value || 0);
const sum = (values: D[]) => values.reduce((a, b) => a.plus(b), new D(0));
function check(ok: unknown, message: string, code = "VALIDATION"): asserts ok {
  if (!ok) throw new AppError(409, code, message);
}

export async function lockPurchaseOrder(tx: Tx, id: string) {
  await setLocalPgSchema(tx);
  await tx.$executeRaw`SELECT id FROM purchase_orders WHERE id = ${id}::uuid FOR UPDATE`;
}

export async function refreshPo(tx: Tx, orderId: string) {
  const items = await tx.purchaseOrderItem.findMany({ where: { orderId } });
  const done = items.every((i) => (i.closedAt || i.receivedQty.gte(i.qty)) && i.pendingQcQty.isZero());
  await tx.purchaseOrder.update({ where: { id: orderId }, data: { status: done ? "received" : "partial" } });
}

function measurements(line: Line, item: PurchaseOrderItem) {
  const deliveredQty = decimal(line.deliveredQty ?? line.qty);
  const pendingQty = decimal(line.pendingQty),
    rejectedQty = decimal(line.rejectedQty);
  const acceptedQty = line.acceptedQty
    ? decimal(line.acceptedQty)
    : deliveredQty.minus(pendingQty).minus(rejectedQty);
  const parts = [acceptedQty, rejectedQty, pendingQty];
  check(
    deliveredQty.gt(0) && parts.every((n) => n.gte(0)) && sum(parts).eq(deliveredQty),
    "Delivered must equal accepted, rejected and pending QC combined.",
  );
  const unit = normalizeUom(item.uom);
  check(!line.uom || unit === normalizeUom(line.uom), "Use the purchase order unit.", "UOM_MISMATCH");
  if (unit === "PCS")
    check(
      parts.every((n) => n.isInteger()) && (!line.pieces || deliveredQty.eq(line.pieces)),
      "Enter whole pieces.",
    );
  const weighing = weighReceipt(line);
  const mass = unit === "KG" || unit === "MT";
  const expected = mass ? deliveredQty.times(unit === "MT" ? 1000 : 1) : null;
  const actualWeight = decimal(weighing.actualWeight ?? expected);
  check(
    actualWeight.gt(0) && (!expected || expected.eq(actualWeight)),
    "Net kg must match the total delivery. Enter measured kg for non-weight units.",
  );
  const weights = [line.acceptedKg, line.rejectedKg, line.pendingKg].map((v, i) => {
    const required = mass ? parts[i].times(unit === "MT" ? 1000 : 1) : null;
    const kg = v ? decimal(v) : (required ?? (parts[i].eq(deliveredQty) ? actualWeight : new D(0)));
    check(
      (!required || required.eq(kg)) && kg.gt(0) === parts[i].gt(0),
      "Reconcile kg for every nonzero QC quantity.",
    );
    return kg;
  });
  check(sum(weights).eq(actualWeight), "Accepted, rejected and pending kg must equal net kg.");
  return {
    ...weighing,
    actualWeight,
    acceptedQty,
    rejectedQty,
    pendingQty,
    deliveredQty,
    acceptedKg: weights[0],
    rejectedKg: weights[1],
    pendingKg: weights[2],
  };
}

function checkOpen(item: PurchaseOrderItem, requested: D, reason?: string | null) {
  const open = item.qty.minus(item.receivedQty).minus(item.pendingQcQty);
  const limit = Number(process.env.GRN_OVER_RECEIPT_PCT || 0);
  check(
    !item.closedAt &&
      open.gt(0) &&
      (requested.lte(open) ||
        (reason &&
          Number.isFinite(limit) &&
          limit > 0 &&
          requested.lte(open.plus(item.qty.times(limit).div(100))))),
    "Line closed or delivery exceeds open quantity including pending QC and drafts.",
    "OVER_RECEIPT",
  );
  return requested.gt(open);
}

async function createDraft(tx: Tx, session: SessionUser, plantId: string, input: Input) {
  const { orderId } = input;
  const order = await tx.purchaseOrder.findFirst({
    where: { id: orderId, plantId },
    include: {
      items: { include: { receiptItems: { where: { receipt: { status: "draft" } } } } },
    },
  });
  check(
    order && RECEIVABLE_PO_STATUSES.some((s) => s === order.status),
    "Select an open, approved PO.",
    "INVALID_STATE",
  );
  const locations = await tx.storageLocation.findMany({ where: { active: true, warehouse: { plantId } } });
  check(
    !input.freightIncluded || !decimal(input.freight).gt(0),
    "Remove separate freight when already included.",
  );
  const totalCharges = sum(
    [input.freight, input.loading, input.insurance, input.handling, input.otherCharges].map(decimal),
  );
  const taxRecoverable = process.env.GRN_GST_TREATMENT !== "capitalize";
  const requests = new Map<string, D>();
  const lines = input.lines.map((line) => {
    const item = order.items.find((i) => i.id === line.orderItemId);
    check(item, "Unknown order line.");
    const locationId = line.locationId || input.locationId;
    check(
      locations.some((l) => l.id === locationId),
      "Choose an active plant location.",
    );
    const amounts = measurements(line, item);
    const previous = requests.get(item.id) ?? sum(item.receiptItems.map((i) => i.deliveredQty));
    const requested = previous.plus(amounts.deliveredQty);
    checkOpen(item, requested, input.approvalReason);
    requests.set(item.id, requested);
    const invoiceRate = decimal(line.invoiceRate || item.rate);
    const subtotal = invoiceRate.times(amounts.deliveredQty).toDecimalPlaces(2);
    const taxAmount = subtotal.times(item.taxPct).div(100).toDecimalPlaces(2);
    return {
      ...amounts,
      id: uuidv7(),
      orderItemId: item.id,
      locationId,
      qty: amounts.acceptedQty,
      uom: item.uom,
      grade: item.grade,
      thickness: item.thickness,
      width: item.width,
      length: item.length,
      diameter: item.diameter,
      finish: item.finish,
      invoiceRate,
      subtotal,
      taxAmount,
      innerDiameter: line.innerDiameter || null,
      outerDiameter: line.outerDiameter || null,
      manufacturer: line.manufacturer,
      certificate: line.certificate,
      certificateAssetId: line.certificateAssetId,
      pieces: line.pieces,
      batchNo: line.batchNo || "",
      internalBatchNo: line.internalBatchNo || null,
      heatNo: line.heatNo,
      rejectionReason: line.rejectionReason,
      inspectionStatus: amounts.pendingQty.gt(0)
        ? "pending"
        : amounts.rejectedQty.gt(0)
          ? amounts.acceptedQty.gt(0)
            ? "partial"
            : "rejected"
          : "accepted",
    };
  });
  const charges = allocate(
    totalCharges,
    lines.map((l) => l.actualWeight),
  );
  const sequence = { plantId, prefix: "STK", year: 0 };
  const counter = await tx.numberSequence.upsert({
    where: { plantId_prefix_year: sequence },
    create: { ...sequence, value: 1 },
    update: { value: { increment: 1 } },
  });
  const id = uuidv7();
  for (const assetId of [
    input.invoiceAssetId,
    input.attachmentId,
    ...lines.map((l) => l.certificateAssetId),
  ]) {
    if (!assetId) continue;
    const bound = await tx.fileAsset.updateMany({
      where: {
        id: assetId,
        plantId,
        uploadedById: session.userId,
        module: "purchasing",
        visibility: "private",
        purpose: "grn",
        entityId: null,
        publicUrl: null,
      },
      data: { entityId: id },
    });
    check(bound.count === 1, "Invalid or already attached private document.");
  }
  await tx.goodsReceipt.create({
    data: {
      id,
      plantId,
      intendedPlantId: plantId,
      orderId,
      number: "#STK-" + String(counter.value).padStart(4, "0"),
      receivedBy: session.userId,
      receivedAt: new Date(),
      receiptDate: input.receiptDate ? new Date(input.receiptDate) : new Date(),
      vehicleRef: input.vehicleRef,
      qcOwner: input.qcOwner,
      invoiceNo: input.invoiceNo,
      challanNo: input.challanNo,
      invoiceDate: input.invoiceDate ? new Date(input.invoiceDate) : null,
      notes: input.notes,
      invoiceAssetId: input.invoiceAssetId,
      attachmentId: input.attachmentId,
      approvalReason: input.approvalReason,
      loading: input.loading || null,
      insurance: input.insurance || null,
      freight: input.freight || null,
      handling: input.handling || null,
      otherCharges: input.otherCharges || null,
      freightIncluded: input.freightIncluded,
      taxRecoverable,
      items: {
        createMany: {
          data: lines.map((line, i) => ({
            ...line,
            allocatedCharges: charges[i],
            landedValue: line.subtotal.plus(charges[i]).plus(taxRecoverable ? 0 : line.taxAmount),
          })),
        },
      },
    },
  });
  return id;
}

async function postDraft(tx: Tx, session: SessionUser, plantId: string, id: string) {
  const receipt = await tx.goodsReceipt.findFirst({
    where: { id, plantId },
    include: {
      items: { include: { orderItem: { include: { material: true } } } },
      order: true,
    },
  });
  check(receipt, "Receipt not found.", "NOT_FOUND");
  check(receipt.status === "draft", "This receipt has already been posted.", "ALREADY_POSTED");
  check(
    RECEIVABLE_PO_STATUSES.some((s) => s === receipt.order.status),
    "Purchase order is closed.",
    "INVALID_STATE",
  );
  const userId = session.userId;
  const quantities = new Map<string, D>();
  let approval = false;
  const limit = Number(process.env.GRN_RATE_VARIANCE_PCT || 0);
  for (const line of receipt.items) {
    const item = line.orderItem;
    const requested = (quantities.get(item.id) ?? new D(0)).plus(line.deliveredQty);
    quantities.set(item.id, requested);
    if (checkOpen(item, requested, receipt.approvalReason)) approval = true;
    const difference = (line.invoiceRate ?? item.rate).minus(item.rate).abs().times(100);
    if (difference.gt(item.rate.times(Number.isFinite(limit) && limit > 0 ? limit : 0))) approval = true;
  }
  if (approval) {
    requirePermission(session, "purchase.approve");
    check(
      (receipt.approvalReason?.trim().length ?? 0) >= 3,
      "Add the approval reason before posting a variance.",
      "APPROVAL_REQUIRED",
    );
  }
  const oldCharges = receipt.items.some((i) => i.landedValue === null)
    ? allocate(
        sum([receipt.freight, receipt.handling, receipt.otherCharges].map(decimal)),
        receipt.items.map((i) =>
          decimal(convertQuantity(i.deliveredQty.toString(), i.uom, "KG") ?? i.actualWeight),
        ),
      )
    : [];
  let received = new D(0);
  for (const [index, line] of receipt.items.entries()) {
    const item = line.orderItem;
    const locationId = line.locationId;
    check(
      locationId &&
        (await tx.storageLocation.findFirst({
          where: { id: locationId, active: true, warehouse: { plantId } },
        })),
      "Invalid destination.",
    );
    const legacy = line.landedValue === null;
    const kg = legacy
      ? decimal(convertQuantity(line.deliveredQty.toString(), line.uom, "KG") ?? line.actualWeight)
      : line.actualWeight!;
    const weights = legacy
      ? allocate(kg, [line.acceptedQty, line.rejectedQty, line.pendingQty], 3)
      : [line.acceptedKg!, line.rejectedKg!, line.pendingKg!];
    const lotValue =
      line.landedValue ?? line.deliveredQty.times(item.rate).toDecimalPlaces(2).plus(oldCharges[index]);
    const costs = allocate(lotValue, weights, 6);
    const batchId = uuidv7();
    const batchNo = line.internalBatchNo || (await nextNumber(tx, plantId, "BATCH"));
    await tx.materialBatch.create({
      data: {
        id: batchId,
        plantId,
        materialId: item.materialId,
        locationId,
        batchNo,
        heatNo: line.heatNo,
        supplierBatchNo: line.batchNo || null,
        supplierId: receipt.order.supplierId,
        grade: item.grade,
        finish: item.finish,
        width: item.width,
        length: item.length,
        thickness: item.thickness,
        diameter: item.diameter,
        receivedQty: line.deliveredQty,
        receivedUom: line.uom,
        weight: kg,
        actualWeightKg: kg,
        pieces: line.pieces,
        lotValue,
        lotKind: "purchase",
        qualityStatus: line.acceptedQty.gt(0) ? "pass" : line.pendingQty.gt(0) ? "pending" : "rejected",
        specs: {
          ...(item.specs as Prisma.InputJsonObject),
          innerDiameter: line.innerDiameter?.toString(),
          outerDiameter: line.outerDiameter?.toString(),
        },
      },
    });
    for (const [i, amount] of [line.acceptedQty, line.rejectedQty, line.pendingQty].entries()) {
      if (amount.isZero()) continue;
      const qty = convertQuantity(amount.toString(), line.uom, item.material.uom);
      check(qty, "Receipt unit cannot be represented in the stock unit.", "UOM_MISMATCH");
      await postMovement(tx, {
        plantId,
        batchId,
        locationId,
        qty,
        uom: item.material.uom,
        type: (["stock_in", "receipt_reject", "receipt"] as const)[i],
        weightKg: weights[i].toString(),
        movementValue: costs[i].toFixed(6),
        referenceType: "goods_receipt",
        referenceId: id,
        referenceLineId: line.id,
        performedBy: userId,
        reason: receipt.number,
      });
    }
    if (line.pendingQty.gt(0))
      await tx.qcInspection.create({ data: { id: uuidv7(), plantId, batchId, kind: "incoming" } });
    await tx.goodsReceiptItem.update({ where: { id: line.id }, data: { batchId } });
    await tx.purchaseOrderItem.update({
      where: { id: item.id },
      data: {
        receivedQty: { increment: line.acceptedQty },
        rejectedQty: { increment: line.rejectedQty },
        pendingQcQty: { increment: line.pendingQty },
      },
    });
    received = received.plus(weights[0]);
  }
  await refreshPo(tx, receipt.orderId);
  await tx.goodsReceipt.update({
    where: { id },
    data: { status: "posted", postedBy: userId, postedAt: new Date(), approvedBy: approval ? userId : null },
  });
  await addDaily(tx, plantId, received.toString(), "0", "0");
  await audit(tx, {
    userId,
    resource: "goods_receipt",
    resourceId: id,
    action: "purchase.receipt.post",
    reason: receipt.approvalReason ?? undefined,
    payload: {
      approval,
      rateTolerancePct: String(limit),
      overReceiptPct: process.env.GRN_OVER_RECEIPT_PCT || "0",
    },
  });
  return { id, number: receipt.number, status: "posted" };
}

export async function receiveAndPostGoods(session: SessionUser, input: Input, key: string | null) {
  requirePermission(session, "purchase.manage");
  const plantId = primaryPlant(session);
  const post = input.post !== false;
  return runCommand({
    serializeRetries: true,
    userId: session.userId,
    key,
    route: post ? "purchase.receipt" : "purchase.receipt.create",
    txOpts: { timeout: 90000, maxWait: 15000 },
    run: async (tx) => {
      await lockPurchaseOrder(tx, input.orderId);
      const id = await createDraft(tx, session, plantId, input);
      if (post) return postDraft(tx, session, plantId, id);
      await audit(tx, {
        userId: session.userId,
        resource: "goods_receipt",
        resourceId: id,
        action: "purchase.receipt.draft",
      });
      return tx.goodsReceipt.findUniqueOrThrow({
        where: { id },
        select: { id: true, number: true, status: true },
      });
    },
  });
}
export function createGoodsReceipt(session: SessionUser, input: Input, key: string | null) {
  return receiveAndPostGoods(session, { ...input, post: false }, key);
}
export function postGoodsReceipt(session: SessionUser, id: string, key: string | null) {
  if (!hasPermission(session, "inventory.receive") && !hasPermission(session, "purchase.approve"))
    requirePermission(session, "purchase.manage");
  const plantId = primaryPlant(session);
  return runCommand({
    serializeRetries: true,
    userId: session.userId,
    key,
    route: "purchase.receipt.post",
    txOpts: { timeout: 90000, maxWait: 15000 },
    run: async (tx) => {
      const receipt = await tx.goodsReceipt.findFirst({ where: { id, plantId } });
      check(receipt, "Receipt not found.", "NOT_FOUND");
      await lockPurchaseOrder(tx, receipt.orderId);
      return postDraft(tx, session, plantId, id);
    },
  });
}

// The GRN keeps the original split. Only the order's cumulative counts change.
export async function settleIncoming(tx: Tx, batchId: string, pass: boolean) {
  const line = await tx.goodsReceiptItem.findFirst({
    where: { batchId, pendingQty: { gt: 0 } },
    include: { receipt: true },
  });
  if (!line) return false;
  await lockPurchaseOrder(tx, line.receipt.orderId);
  const item = await tx.purchaseOrderItem.update({
    where: { id: line.orderItemId },
    data: {
      pendingQcQty: { decrement: line.pendingQty },
      ...(pass
        ? { receivedQty: { increment: line.pendingQty } }
        : { rejectedQty: { increment: line.pendingQty } }),
    },
  });
  check(item.pendingQcQty.gte(0), "This QC decision has already been posted.");
  await refreshPo(tx, item.orderId);
  if (pass) await addDaily(tx, line.receipt.plantId, line.pendingKg!.toString(), "0", "0");
  return line.acceptedQty.gt(0);
}
