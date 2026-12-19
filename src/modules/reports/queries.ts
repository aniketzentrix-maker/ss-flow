import { prisma } from "@/db";
import { qtyText } from "@/lib/domain/qty";

export type AuditTrailFilters = {
  from?: string;
  to?: string;
  employeeId?: string;
  action?: string;
  resource?: string;
};

function startOfDay(value?: string) {
  return value ? new Date(`${value}T00:00:00.000Z`) : undefined;
}

function endOfDay(value?: string) {
  return value ? new Date(`${value}T23:59:59.999Z`) : undefined;
}

export async function reportAuditTrail(plantIds: string[], filters: AuditTrailFilters = {}) {
  const memberships = await prisma.userPlantAccess.findMany({
    where: { plantId: { in: plantIds } },
    select: { userId: true },
  });
  const scopedUserIds = memberships.map((row) => row.userId);
  if (filters.employeeId && !scopedUserIds.includes(filters.employeeId)) return [];
  const rows = await prisma.auditEvent.findMany({
    where: {
      OR: [{ userId: { in: scopedUserIds } }, { userId: null }],
      ...(filters.employeeId ? { userId: filters.employeeId } : {}),
      ...(filters.action ? { action: { contains: filters.action, mode: "insensitive" as const } } : {}),
      ...(filters.resource ? { resource: { contains: filters.resource, mode: "insensitive" as const } } : {}),
      createdAt: { gte: startOfDay(filters.from), lte: endOfDay(filters.to) },
    },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  const userIds = [...new Set(rows.map((row) => row.userId).filter((id): id is string => Boolean(id)))];
  const users = await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, name: true, email: true },
  });
  const userById = new Map(users.map((user) => [user.id, user]));
  return rows.map((row) => ({
    id: row.id,
    employee: row.userId ? userById.get(row.userId)?.name ?? userById.get(row.userId)?.email ?? "Unknown user" : "System",
    employeeEmail: row.userId ? userById.get(row.userId)?.email ?? "" : "",
    action: row.action,
    resource: row.resource,
    resourceId: row.resourceId,
    reason: row.reason,
    payload: row.payload,
    createdAt: row.createdAt,
  }));
}

export async function reportStockSummary(plantIds: string[]) {
  const rows = await prisma.stockBalance.groupBy({
    by: ["plantId"],
    where: { plantId: { in: plantIds } },
    _sum: {
      availableQty: true,
      reservedQty: true,
      qcHoldQty: true,
      wipQty: true,
      finishedQty: true,
      scrapQty: true,
      rejectedQty: true,
      inTransitQty: true,
    },
  });
  const sumQty = (key: keyof (typeof rows)[number]["_sum"]) =>
    qtyText(rows.reduce((total, row) => total + Number(row._sum[key] ?? 0), 0));
  return {
    available: sumQty("availableQty"),
    reserved: sumQty("reservedQty"),
    qcHold: sumQty("qcHoldQty"),
    wip: sumQty("wipQty"),
    finished: sumQty("finishedQty"),
    scrap: sumQty("scrapQty"),
    rejected: sumQty("rejectedQty"),
    inTransit: sumQty("inTransitQty"),
  };
}

export async function reportSalesSummary(plantIds: string[]) {
  const orders = await prisma.salesOrder.groupBy({
    by: ["status"],
    where: { plantId: { in: plantIds } },
    _count: true,
  });
  return orders.map((row) => ({ status: row.status, count: row._count }));
}

export async function reportPendingPurchase(plantIds: string[]) {
  const items = await prisma.purchaseOrderItem.findMany({
    where: { order: { plantId: { in: plantIds }, status: { in: ["approved", "partial"] } } },
    include: { order: { include: { supplier: true } } },
    take: 100,
  });
  return items.map((item) => ({
    orderId: item.orderId,
    po: item.order.number,
    supplier: item.order.supplier.name,
    material: item.description,
    pending: qtyText(Number(item.qty) - Number(item.receivedQty)),
  }));
}

export async function reportJobsByStatus(plantIds: string[]) {
  return prisma.jobCard.groupBy({
    by: ["status"],
    where: { plantId: { in: plantIds } },
    _count: true,
  });
}

export type PurchaseOrderReportFilters = {
  q?: string;
  supplierId?: string;
  status?: string;
  materialId?: string;
  from?: string;
  to?: string;
};

export async function reportPurchaseOrders(plantIds: string[], filters: PurchaseOrderReportFilters = {}) {
  const createdAt = filters.from || filters.to
    ? { ...(filters.from ? { gte: startOfDay(filters.from) } : {}), ...(filters.to ? { lte: endOfDay(filters.to) } : {}) }
    : undefined;
  const q = filters.q?.trim();
  const orders = await prisma.purchaseOrder.findMany({
    where: {
      NOT: { status: "deleted" },
      plantId: { in: plantIds },
      ...(filters.supplierId ? { supplierId: filters.supplierId } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...(createdAt ? { createdAt } : {}),
      ...(filters.materialId ? { items: { some: { materialId: filters.materialId } } } : {}),
      ...(q ? { OR: [{ number: { contains: q, mode: "insensitive" as const } }, { supplier: { name: { contains: q, mode: "insensitive" as const } } }] } : {}),
    },
    include: { supplier: { select: { name: true } }, plant: { select: { name: true } }, items: { include: { material: { select: { name: true, code: true, category: true } } } } },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  return orders.flatMap((order) => order.items.map((item) => ({
    id: item.id, orderId: order.id, number: order.number, createdAt: order.createdAt, expectedDate: order.expectedDate,
    supplier: order.supplier.name, plant: order.plant.name, status: order.status, material: item.material.name,
    code: item.material.code, category: item.material.category, ordered: qtyText(item.qty), received: qtyText(item.receivedQty),
    pending: qtyText(Number(item.qty) - Number(item.receivedQty)), uom: item.uom,
  })));
}

export type SalesOrderReportFilters = {
  q?: string;
  customerId?: string;
  status?: string;
  productId?: string;
  from?: string;
  to?: string;
};

export async function reportSalesOrders(plantIds: string[], filters: SalesOrderReportFilters = {}) {
  const orderDate = filters.from || filters.to
    ? { ...(filters.from ? { gte: startOfDay(filters.from) } : {}), ...(filters.to ? { lte: endOfDay(filters.to) } : {}) }
    : undefined;
  const q = filters.q?.trim();
  const orders = await prisma.salesOrder.findMany({
    where: {
      NOT: { status: "deleted" },
      plantId: { in: plantIds },
      ...(filters.customerId ? { customerId: filters.customerId } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...(orderDate ? { orderDate } : {}),
      ...(filters.productId ? { items: { some: { productId: filters.productId } } } : {}),
      ...(q ? { OR: [{ number: { contains: q, mode: "insensitive" as const } }, { customer: { name: { contains: q, mode: "insensitive" as const } } }] } : {}),
    },
    include: { customer: { select: { name: true } }, plant: { select: { name: true } }, items: { include: { product: { select: { name: true, code: true, category: true } } } } },
    orderBy: { orderDate: "desc" },
    take: 500,
  });
  return orders.flatMap((order) => order.items.map((item) => ({
    id: item.id, orderId: order.id, number: order.number, orderDate: order.orderDate, requiredDate: order.requiredDeliveryDate,
    promisedDate: order.promisedDate, customer: order.customer.name, plant: order.plant.name, status: order.status,
    product: item.product.name, code: item.product.code, category: item.product.category, ordered: qtyText(item.qtyOrdered),
    produced: qtyText(item.qtyProduced), dispatched: qtyText(item.qtyDispatched), pending: qtyText(Number(item.qtyOrdered) - Number(item.qtyDispatched)), uom: item.uom,
  })));
}
