import { legacyCategoryFromProductType, type ProductType } from "@/lib/domain/master-entities";
import { resolveCatalogProductTypeValue } from "@/lib/domain/material-specifications";
import type { Prisma } from "@prisma/client";
import type { SessionUser } from "@/lib/auth/session";
import { initialPoApproval } from "./order-approval";
import { isAdminSession } from "@/lib/rbac/authz";
import { assertPlant, plantIdsForSession } from "@/lib/access";
import { AppError } from "@/lib/errors";
import { uuidv7 } from "@/lib/ids";
import { audit, nextNumber, runCommand } from "@/lib/inventory/post";
import { allow } from "@/modules/shared/allow";
import {
  PO_STATUSES,
  canApprovePo,
  canCancelPo,
  canEditPo,
  derivePoReceiptStatus,
  validRevisedQuantity,
  canSendPo,
  canSubmitPo,
} from "./domain";

type Tx = Prisma.TransactionClient;

async function findPurchaseOrder(tx: Tx, session: SessionUser, orderId: string, include?: Prisma.PurchaseOrderInclude) {
  const plantIds = await plantIdsForSession(session);
  const order = await tx.purchaseOrder.findFirst({
    where: { id: orderId, plantId: { in: plantIds }, status: { not: "deleted" } },
    ...(include ? { include } : {}),
  });
  if (!order) throw new AppError(404, "NOT_FOUND", "Purchase order was not found.");
  return order;
}

type PoLineInput = {
  lineId?: string;
  materialId?: string;
  productId?: string;
  qty: string;
  uom?: string;
  rate: string;
  taxPct?: string;
  grade?: string;
  thickness?: string;
  width?: string;
  length?: string;
  diameter?: string;
  finish?: string;
};

async function loadMaterials(tx: Tx, lines: PoLineInput[], plantId: string) {
  for (const line of lines) {
    const qtyNum = Number(line.qty);
    if (!line.qty || isNaN(qtyNum) || qtyNum <= 0) {
      throw new AppError(400, "VALIDATION", "Purchase order line quantity must be greater than zero.");
    }
  }
  // Catalog products can be purchased even when their manufacturing supply mode
  // defaults purchaseAllowed to false. Legacy material-only requests keep that check.
  const catalog = new Map<string, { id: string; name: string }>();
  for (const line of lines) {
    const productId = line.productId;
    if (!productId || catalog.has(productId)) continue;
    const product = await tx.product.findFirst({
      where: { id: productId, plantId, isActive: true },
      include: { baseUnit: { select: { symbol: true } } },
    });
    if (!product) throw new AppError(400, "VALIDATION", "Catalog product is unavailable for this plant.");
    const existing = await tx.materialMaster.findFirst({
      where: { plantId, code: { equals: product.sku, mode: "insensitive" } },
      orderBy: [{ active: "desc" }, { id: "asc" }],
      select: { id: true },
    });
    const base = existing ?? await tx.materialMaster.upsert({
      where: { plantId_code: { plantId, code: product.sku } },
      update: {},
      create: {
        id: uuidv7(), plantId, code: product.sku, name: product.name,
        category: legacyCategoryFromProductType(product.productType as ProductType),
        categoryId: product.categoryId, productType: product.productType,
        shape: resolveCatalogProductTypeValue(
          product.supplyMode === "manufactured" ? "manufactured" : "trading",
          product.name.replace(/^SS\s+/i, ""), product.sku,
        ) || "product",
        uom: product.baseUnit?.symbol || "KG", taxRate: product.gstPercent,
        manufacturingAllowed: product.supplyMode !== "purchased",
      },
      select: { id: true },
    });
    catalog.set(productId, { id: base.id, name: product.name });
  }
  const ids = lines.map(line => line.productId ? catalog.get(line.productId)!.id : line.materialId!);
  const materialIds = [...new Set(ids)];
  const materials = await tx.materialMaster.findMany({
    where: {
      id: { in: materialIds },
      plantId,
    },
    include: { productCategory: { select: { id: true, name: true, code: true, status: true, categoryType: true } } },
  });
  const byId = new Map(materials.map(material => [material.id, material]));
  return lines.map((line, index) => {
    // An active catalog SKU may still reference an archived stock record.
    // Check legacy selections per line even if they share a catalog line's stock ID.
    const material = byId.get(ids[index]);
    if (!material || (!line.productId && !material.active)) {
      throw new AppError(400, "VALIDATION", `Material on line ${index + 1} is unavailable for this plant.`);
    }
    if (!line.productId && !material.purchaseAllowed) {
      throw new AppError(400, "VALIDATION", `Material "${material.name}" is not eligible for purchase.`);
    }
    if (material.productCategory) {
      if (material.productCategory.status !== "active") {
        throw new AppError(
          409,
          "CATEGORY_INACTIVE",
          `Category "${material.productCategory.name}" is not active. Activate it before creating purchase orders.`,
        );
      }
      if (material.productCategory.categoryType === "scrap") {
        throw new AppError(400, "VALIDATION", `Category "${material.productCategory.name}" (scrap) is not eligible for purchase orders.`);
      }
    }
    return line.productId ? { ...material, name: catalog.get(line.productId)!.name } : material;
  });
}

function snapshotLine(
  material: Awaited<ReturnType<typeof loadMaterials>>[number],
  line: PoLineInput,
) {
  return {
    id: uuidv7(),
    materialId: material.id,
    description: material.name,
    grade: line.grade?.trim() || material.grade,
    thickness: line.thickness?.trim() || material.thickness?.toString() || null,
    width: line.width?.trim() || material.width?.toString() || null,
    length: line.length?.trim() || material.length?.toString() || null,
    diameter: line.diameter?.trim() || material.diameter?.toString() || null,
    finish: line.finish?.trim() || null,
    qty: line.qty,
    rate: line.rate,
    taxPct: line.taxPct ?? material.taxRate?.toString() ?? "0",
    uom: (line.uom?.trim().toUpperCase() || material.purchaseUom || material.uom).toUpperCase(),
    specs: {
      category: material.category,
      categoryId: material.categoryId,
      categoryName: material.productCategory?.name ?? material.category,
      hsnCode: material.hsnCode,
      brand: material.brand,
      shape: material.shape,
    } satisfies Prisma.InputJsonObject,
  };
}

export async function createPurchaseOrder(
  session: SessionUser,
  input: {
    plantId: string;
    supplierId: string;
    expectedDate?: string;
    notes?: string;
    submit?: boolean;
    lines: PoLineInput[];
  },
  key: string | null,
) {
  allow(session, "purchase.manage");
  const plantId = input.plantId;
  assertPlant(session, plantId);
  return runCommand({
    userId: session.userId,
    route: "purchase.order",
    key,
    run: async (tx) => {
      const supplier = await tx.supplier.findFirst({ where: { id: input.supplierId, archivedAt: null, isDemo: false } });
      if (!supplier) throw new AppError(404, "NOT_FOUND", "Supplier was not found.");
      const materials = await loadMaterials(tx, input.lines, plantId);
      const number = await nextNumber(tx, plantId, "PO");
      const approval = initialPoApproval(session, input.submit);
      const { status } = approval;
      const order = await tx.purchaseOrder.create({
        data: {
          id: uuidv7(),
          plantId,
          supplierId: supplier.id,
          number,
          ...approval,
          expectedDate: input.expectedDate ? new Date(input.expectedDate) : null,
          notes: input.notes?.trim() || null,
          createdBy: session.userId,
          items: {
            create: input.lines.map((line, index) => snapshotLine(materials[index], line)),
          },
        },
      });
      await audit(tx, {
        userId: session.userId,
        action: "purchase.create",
        resource: "purchase_order",
        resourceId: order.id,
        payload: { status },
      });
      return { id: order.id, number, status };
    },
  });
}

export async function updatePurchaseOrder(
  session: SessionUser,
  orderId: string,
  input: {
    updatedAt: string;
    lines: PoLineInput[];
  },
  key: string | null,
) {
  allow(session, "purchase.manage");
  return runCommand({
    userId: session.userId,
    route: "purchase.order.update",
    key,
    run: async (tx) => {
      const order = await findPurchaseOrder(tx, session, orderId, { items: true });
      if (!canEditPo(order.status)) {
        throw new AppError(409, "INVALID_STATE", "This order cannot be edited.");
      }
      const review = order.status !== PO_STATUSES.draft;
      // PostgreSQL stores microseconds, but the browser receives millisecond precision.
      const version = new Date(input.updatedAt);
      const locked = await tx.purchaseOrder.updateMany({
        where: {
          id: order.id, status: order.status,
          updatedAt: { gte: version, lt: new Date(version.getTime() + 1) },
        },
        data: {
          updatedAt: new Date(),
          ...(review ? {
            status: PO_STATUSES.pendingApproval, submittedAt: new Date(),
            approvedAt: null, approvedBy: null, sentAt: null,
          } : {}),
        },
      });
      if (!locked.count) throw new AppError(409, "INVALID_STATE", "Order changed. Refresh before editing.");
      const current = await tx.purchaseOrderItem.findMany({
        where: { orderId },
        include: { receiptItems: { where: { receipt: { status: { not: "cancelled" } } }, select: { id: true }, take: 1 } },
      });
      const remaining = new Map(current.map(item => [item.id, item]));
      const editable: PoLineInput[] = [];
      for (const line of input.lines) {
        const previous = line.lineId && remaining.get(line.lineId);
        if (!previous || (!previous.receiptItems.length && previous.receivedQty.isZero() && previous.rejectedQty.isZero())) {
          editable.push(line);
          continue;
        }
        // Only change the commercial requirement. Receipt and stock snapshots stay intact.
        if (!validRevisedQuantity(line.qty, previous.qty.toString(), previous.receivedQty.toString())) {
          throw new AppError(400, "VALIDATION", "Quantity must be positive and cannot be reduced below received quantity.");
        }
        remaining.delete(previous.id);
        await tx.purchaseOrderItem.update({
          where: { id: previous.id },
          data: {
            qty: line.qty,
            rate: line.rate,
            grade: line.grade === undefined ? undefined : line.grade.trim() || null,
            thickness: line.thickness === undefined ? undefined : line.thickness || null,
          },
        });
      }
      const materials = await loadMaterials(tx, editable, order.plantId);
      for (const [index, line] of editable.entries()) {
        const material = materials[index];
        const data = snapshotLine(material, line);
        if (!line.lineId) {
          await tx.purchaseOrderItem.create({ data: { ...data, orderId } });
          continue;
        }
        const previous = remaining.get(line.lineId);
        if (!previous) throw new AppError(409, "INVALID_STATE", "Order line changed. Refresh before editing.");
        remaining.delete(line.lineId);
        const same = previous.materialId === material.id;
        if (!same && previous.linkedRequirementId) {
          throw new AppError(409, "INVALID_STATE", "A linked requirement cannot change material.");
        }
        await tx.purchaseOrderItem.update({
          where: { id: previous.id },
          data: {
            ...data, id: previous.id,
            ...(same ? {
              specs: previous.specs as Prisma.InputJsonValue, description: previous.description,
              length: previous.length, diameter: previous.diameter, taxPct: previous.taxPct,
              grade: line.grade?.trim() || null, thickness: line.thickness || null, width: line.width || null,
            } : {}),
          },
        });
      }
      if (remaining.size) throw new AppError(409, "INVALID_STATE", "Refresh to include all current materials.");
      await audit(tx, {
        userId: session.userId,
        action: "purchase.update",
        payload: { previousStatus: order.status, previousApprover: order.approvedBy, lineCount: input.lines.length },
        resource: "purchase_order",
        resourceId: order.id,
      });
      return { id: order.id };
    },
  });
}

export async function submitPurchaseOrder(session: SessionUser, orderId: string, key: string | null) {
  allow(session, "purchase.submit");
  return runCommand({
    userId: session.userId,
    route: "purchase.submit",
    key,
    run: async (tx) => {
      const order = await findPurchaseOrder(tx, session, orderId);
      if (!canSubmitPo(order.status)) {
        throw new AppError(409, "INVALID_STATE", "This order cannot be submitted.");
      }
      await tx.purchaseOrder.update({
        where: { id: order.id, status: order.status },
        data: { status: PO_STATUSES.pendingApproval, submittedAt: new Date() },
      });
      await audit(tx, {
        userId: session.userId,
        action: "purchase.submit",
        resource: "purchase_order",
        resourceId: order.id,
      });
      return { id: order.id, status: PO_STATUSES.pendingApproval };
    },
  });
}

export async function approvePurchaseOrder(session: SessionUser, orderId: string, key: string | null) {
  allow(session, "purchase.approve");
  return runCommand({
    userId: session.userId,
    route: "purchase.approve",
    key,
    run: async (tx) => {
      const order = await findPurchaseOrder(tx, session, orderId);
      const adminDraft = isAdminSession(session) && order.status === PO_STATUSES.draft;
      if (!adminDraft && !canApprovePo(order.status)) {
        throw new AppError(409, "INVALID_STATE", "This order is not waiting for approval.");
      }
      const items = await tx.purchaseOrderItem.findMany({ where: { orderId }, select: { qty: true, receivedQty: true } });
      const status = items.some(item => item.receivedQty.gt(0))
        ? derivePoReceiptStatus(items.map(item => ({ qty: item.qty.toString(), receivedQty: item.receivedQty.toString() })))
        : PO_STATUSES.approved;
      await tx.purchaseOrder.update({
        where: {
          id: order.id, status: order.status,
          updatedAt: { gte: order.updatedAt, lt: new Date(order.updatedAt.getTime() + 1) },
        },
        data: {
          status,
          ...(adminDraft ? { submittedAt: new Date() } : {}),
          approvedBy: session.userId,
          approvedAt: new Date(),
        },
      });
      await audit(tx, {
        userId: session.userId,
        action: "purchase.approve",
        resource: "purchase_order",
        resourceId: order.id,
      });
      return { id: order.id, status };
    },
  });
}

export async function sendPurchaseOrder(session: SessionUser, orderId: string, key: string | null) {
  allow(session, "purchase.manage");
  return runCommand({
    userId: session.userId,
    route: "purchase.send",
    key,
    run: async (tx) => {
      const order = await findPurchaseOrder(tx, session, orderId);
      if (!canSendPo(order.status)) {
        throw new AppError(409, "INVALID_STATE", "Only approved orders can be sent to the supplier.");
      }
      await tx.purchaseOrder.update({
        where: { id: order.id, status: PO_STATUSES.approved },
        data: { status: PO_STATUSES.sent, sentAt: new Date() },
      });
      await audit(tx, {
        userId: session.userId,
        action: "purchase.send",
        resource: "purchase_order",
        resourceId: order.id,
      });
      return { id: order.id, status: PO_STATUSES.sent };
    },
  });
}

export async function deletePurchaseOrder(session: SessionUser, orderId: string, key: string | null) {
  allow(session, "purchase.manage");
  allow(session, "purchase.cancel");
  return runCommand({
    userId: session.userId,
    route: "purchase.delete." + orderId,
    key,
    run: async tx => {
      const order = await findPurchaseOrder(tx, session, orderId);
      const result = await tx.purchaseOrder.updateMany({
        where: { id: order.id, plantId: order.plantId, status: order.status },
        data: { status: "deleted" },
      });
      if (!result.count) throw new AppError(409, "INVALID_STATE", "Order changed. Refresh and try again.");
      await audit(tx, {
        userId: session.userId,
        action: "purchase.delete",
        resource: "purchase_order",
        resourceId: order.id,
        payload: { previousStatus: order.status, number: order.number },
      });
      return { id: order.id };
    },
  });
}

export async function cancelPurchaseOrder(
  session: SessionUser,
  orderId: string,
  reason: string,
  key: string | null,
) {
  allow(session, "purchase.cancel");
  return runCommand({
    userId: session.userId,
    route: "purchase.cancel",
    key,
    run: async (tx) => {
      const order = await findPurchaseOrder(tx, session, orderId);
      if (!canCancelPo(order.status)) {
        throw new AppError(409, "INVALID_STATE", "This order cannot be cancelled.");
      }
      const postedReceipts = await tx.goodsReceipt.count({
        where: { orderId: order.id, status: "posted" },
      });
      if (postedReceipts > 0) {
        throw new AppError(409, "INVALID_STATE", "Posted receipts exist; cancel is not allowed.");
      }
      await tx.purchaseOrder.update({
        where: { id: order.id, status: order.status },
        data: {
          status: PO_STATUSES.cancelled,
          cancelledAt: new Date(),
          cancelledBy: session.userId,
        },
      });
      await tx.goodsReceipt.updateMany({
        where: { orderId: order.id, status: "draft" },
        data: { status: "cancelled" },
      });
      await audit(tx, {
        userId: session.userId,
        action: "purchase.cancel",
        resource: "purchase_order",
        resourceId: order.id,
        reason,
      });
      return { id: order.id, status: PO_STATUSES.cancelled };
    },
  });
}
