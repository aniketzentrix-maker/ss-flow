import type { SessionUser } from "@/lib/auth/session";
import { leadScope } from "@/modules/leads/access";
import { catalogStock } from "@/modules/masters/catalog-stock";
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

export async function reportAuditTrail(session: SessionUser, filters: AuditTrailFilters = {}) {
  const plantIds = session.plantIds;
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
  const resources = ["lead", "lead_item", "quotation"];
  const ids = rows.filter(row => resources.includes(row.resource)).map(row => row.resourceId).filter((id): id is string => !!id);
  const visible = new Set<string>();
  if (ids.length) {
    const scope = leadScope(session);
    const [leads, items, quotes] = await Promise.all([
      prisma.lead.findMany({ where: { id: { in: ids }, ...scope }, select: { id: true } }),
      prisma.leadItem.findMany({ where: { id: { in: ids }, lead: scope }, select: { id: true } }),
      prisma.quotation.findMany({ where: { id: { in: ids }, lead: scope }, select: { id: true } }),
    ]);
    for (const row of [...leads, ...items, ...quotes]) visible.add(row.id);
  }
  const userIds = [...new Set(rows.map((row) => row.userId).filter((id): id is string => Boolean(id)))];
  const users = await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, name: true, email: true },
  });
  const userById = new Map(users.map((user) => [user.id, user]));
  return rows.filter(row => !resources.includes(row.resource) || visible.has(row.resourceId ?? "")).map((row) => ({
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
  const catalog = await catalogStock(plantIds);
  const items = await prisma.purchaseOrderItem.findMany({
    where: { materialId: { in: catalog.ids() }, order: { plantId: { in: plantIds }, status: { in: ["approved", "partial"] } } },
    include: { order: { include: { supplier: true } } },
    take: 100,
  });
  return items.map((item) => ({
    orderId: item.orderId,
    po: item.order.number,
    supplier: item.order.supplier.name,
    material: catalog.byMaterial.get(item.materialId)!.name,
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
  const catalog = await catalogStock(plantIds);
  const selected = { in: catalog.ids(filters.materialId) };
    const orders = await prisma.purchaseOrder.findMany({
    where: {
      NOT: { status: "deleted" },
      plantId: { in: plantIds },
      ...(filters.supplierId ? { supplierId: filters.supplierId } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...(createdAt ? { createdAt } : {}),
      items: { some: { materialId: selected } },
      ...(q ? { OR: [{ number: { contains: q, mode: "insensitive" as const } }, { supplier: { name: { contains: q, mode: "insensitive" as const } } }] } : {}),
    },
    include: { supplier: { select: { name: true } }, plant: { select: { name: true } }, items: { where: { materialId: selected }, include: { material: { select: { name: true, code: true, category: true } } } } },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  return orders.flatMap((order) => order.items.map((item) => ({
    id: item.id, orderId: order.id, number: order.number, createdAt: order.createdAt, expectedDate: order.expectedDate,
    supplier: order.supplier.name, plant: order.plant.name, status: order.status, material: catalog.byMaterial.get(item.materialId)!.name,
    code: catalog.byMaterial.get(item.materialId)!.code, category: item.material.category, ordered: qtyText(item.qty), received: qtyText(item.receivedQty),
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
  const catalog = await catalogStock(plantIds);
  const selected = { in: catalog.ids(filters.productId) };
    const orders = await prisma.salesOrder.findMany({
    where: {
      NOT: { status: "deleted" },
      plantId: { in: plantIds },
      ...(filters.customerId ? { customerId: filters.customerId } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...(orderDate ? { orderDate } : {}),
      items: { some: { productId: selected } },
      ...(q ? { OR: [{ number: { contains: q, mode: "insensitive" as const } }, { customer: { name: { contains: q, mode: "insensitive" as const } } }] } : {}),
    },
    include: { customer: { select: { name: true } }, plant: { select: { name: true } }, items: { where: { productId: selected }, include: { product: { select: { name: true, code: true, category: true } } } } },
    orderBy: { orderDate: "desc" },
    take: 500,
  });
  return orders.flatMap((order) => order.items.map((item) => ({
    id: item.id, orderId: order.id, number: order.number, orderDate: order.orderDate, requiredDate: order.requiredDeliveryDate,
    promisedDate: order.promisedDate, customer: order.customer.name, plant: order.plant.name, status: order.status,
    product: catalog.byMaterial.get(item.productId)!.name, code: catalog.byMaterial.get(item.productId)!.code, category: item.product.category, ordered: qtyText(item.qtyOrdered),
    produced: qtyText(item.qtyProduced), dispatched: qtyText(item.qtyDispatched), pending: qtyText(Number(item.qtyOrdered) - Number(item.qtyDispatched)), uom: item.uom,
  })));
}
