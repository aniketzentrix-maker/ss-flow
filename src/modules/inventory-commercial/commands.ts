import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { audit, nextNumber, runCommand } from "@/lib/inventory/post";
import { uuidv7 } from "@/lib/ids";
import { AppError } from "@/lib/errors";
import type { SessionUser } from "@/lib/auth/session";
import { resolveStockId } from "@/modules/masters/catalog-base";

export const priceBookEntrySchema = z.object({
  productId: z.string().uuid().optional(),
  // Accept the older form field while a previously open client tab refreshes.
  materialId: z.string().uuid().optional(),
  uom: z.string().trim().min(1).max(20),
  minQty: z.number().nonnegative(),
  maxQty: z.number().positive().optional().nullable(),
  unitPrice: z.number().nonnegative(),
  discountPct: z.number().min(0).max(100).default(0),
}).refine((entry) => Boolean(entry.productId || entry.materialId), { message: "Choose a product." });

export const priceBookSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).optional(),
  customerId: z.string().uuid().optional().or(z.literal("")),
  validFrom: z.string().optional().or(z.literal("")),
  validUntil: z.string().optional().or(z.literal("")),
  entry: priceBookEntrySchema.optional(),
});

export const invoiceSchema = z.object({ salesOrderId: z.string().uuid(), dueDate: z.string().optional().or(z.literal("")), paymentTerms: z.string().max(500).optional(), notes: z.string().max(2000).optional() });
export const paymentSchema = z.object({ amount: z.number().positive(), method: z.string().max(80).optional(), reference: z.string().max(120).optional(), notes: z.string().max(1000).optional() });
export const invoiceDraftUpdateSchema = z.object({
  dueDate: z.string().optional().or(z.literal("")),
  paymentTerms: z.string().max(500).optional(),
  notes: z.string().max(2000).optional(),
  items: z.array(z.object({
    id: z.string().uuid(),
    quantity: z.number().positive(),
    unitPrice: z.number().nonnegative(),
    discountPct: z.number().min(0).max(100),
    taxPct: z.number().min(0).max(100),
  })).min(1),
});
export const creditNoteSchema = z.object({ amount: z.number().positive(), reason: z.string().trim().min(3).max(1000) });
export const recurringTemplateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  frequency: z.enum(["weekly", "monthly", "yearly"]),
  intervalCount: z.number().int().min(1).max(24).default(1),
  nextRunAt: z.string().min(10),
  endAt: z.string().optional().or(z.literal("")),
});
export const recurringScheduleToggleSchema = z.object({ active: z.boolean() });

function invoiceLineTotals(line: { quantity: number; unitPrice: number; discountPct: number; taxPct: number }) {
  const lineSubtotal = Number((line.quantity * line.unitPrice).toFixed(2));
  const lineDiscount = Number((lineSubtotal * line.discountPct / 100).toFixed(2));
  const lineTax = Number(((lineSubtotal - lineDiscount) * line.taxPct / 100).toFixed(2));
  return { lineSubtotal, lineDiscount, lineTax, lineTotal: Number((lineSubtotal - lineDiscount + lineTax).toFixed(2)) };
}

function nextRecurringDate(date: Date, frequency: "weekly" | "monthly" | "yearly", count: number) {
  const next = new Date(date);
  if (frequency === "weekly") next.setUTCDate(next.getUTCDate() + count * 7);
  else if (frequency === "monthly") {
    const day = next.getUTCDate();
    next.setUTCDate(1);
    next.setUTCMonth(next.getUTCMonth() + count);
    const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
    next.setUTCDate(Math.min(day, lastDay));
  } else {
    const month = next.getUTCMonth();
    const day = next.getUTCDate();
    next.setUTCDate(1);
    next.setUTCFullYear(next.getUTCFullYear() + count);
    const lastDay = new Date(Date.UTC(next.getUTCFullYear(), month + 1, 0)).getUTCDate();
    next.setUTCMonth(month);
    next.setUTCDate(Math.min(day, lastDay));
  }
  return next;
}

function aggregateInvoiceLines(lines: { lineSubtotal: number; lineDiscount: number; lineTax: number; lineTotal: number }[]) {
  const subtotal = Number(lines.reduce((sum, line) => sum + line.lineSubtotal, 0).toFixed(2));
  const discountTotal = Number(lines.reduce((sum, line) => sum + line.lineDiscount, 0).toFixed(2));
  const taxTotal = Number(lines.reduce((sum, line) => sum + line.lineTax, 0).toFixed(2));
  return { subtotal, discountTotal, taxTotal, total: Number((subtotal - discountTotal + taxTotal).toFixed(2)) };
}

async function resolvePriceBookProduct(tx: Prisma.TransactionClient, plantId: string, selectionId: string, uom: string) {
  let product = await tx.product.findFirst({
    where: { id: selectionId, plantId, isActive: true },
    select: {
      id: true,
      baseUnit: { select: { symbol: true } },
      allowedUoms: { where: { isActive: true, unit: { isActive: true } }, select: { unit: { select: { symbol: true } } } },
    },
  });
  if (!product) {
    const material = await tx.materialMaster.findFirst({ where: { id: selectionId, plantId, productVariant: null, active: true }, select: { code: true } });
    if (material) {
      product = await tx.product.findFirst({ where: { plantId, isActive: true, sku: { equals: material.code, mode: "insensitive" } }, select: { id: true, baseUnit: { select: { symbol: true } }, allowedUoms: { where: { isActive: true, unit: { isActive: true } }, select: { unit: { select: { symbol: true } } } } } });
    }
  }
  if (!product) throw new AppError(404, "PRODUCT_NOT_FOUND", "Active catalog product was not found in this plant.");
  const allowed = product.allowedUoms.length
    ? product.allowedUoms.map((row) => row.unit.symbol)
    : product.baseUnit?.symbol ? [product.baseUnit.symbol] : [];
  if (!allowed.some((symbol) => symbol.trim().toUpperCase() === uom.trim().toUpperCase())) {
    throw new AppError(400, "INVALID_PRODUCT_UOM", "Choose a unit of measure configured for this product.");
  }
  const materialId = product.id ? await resolveStockId(tx, plantId, product.id) : selectionId;
  // Match the sales-order resolver: a valid linked stock record may be an
  // existing legacy/variant row and does not need to be a base MaterialMaster.
  const material = await tx.materialMaster.findFirst({ where: { id: materialId, plantId, salesAllowed: true }, select: { id: true } });
  if (!material) throw new AppError(404, "PRODUCT_NOT_FOUND", "This catalog product is not enabled for sales in this plant.");
  return material.id;
}

export async function createPriceBook(session: SessionUser, body: z.infer<typeof priceBookSchema>, key: string | null) {
  const plantId = session.plantIds[0];
  if (!plantId) throw new AppError(403, "PLANT_REQUIRED", "No active plant assigned.");
  const id = uuidv7();
  return runCommand({ userId: session.userId, route: "inventory.price-books.create", key, run: async (tx) => {
    if (body.validFrom && body.validUntil && new Date(body.validUntil) < new Date(body.validFrom)) {
      throw new AppError(400, "INVALID_PRICE_BOOK_DATES", "Valid-until date must be on or after valid-from date.");
    }
    if (body.customerId) {
      const customer = await tx.customer.findFirst({ where: { id: body.customerId, plantId } });
      if (!customer) throw new AppError(404, "CUSTOMER_NOT_FOUND", "Customer was not found in this plant.");
    }
    if (body.entry?.maxQty != null && body.entry.maxQty <= body.entry.minQty) {
      throw new AppError(400, "INVALID_PRICE_TIER", "Maximum quantity must be greater than minimum quantity.");
    }
    let entryMaterialId: string | undefined;
    if (body.entry) {
      const productSelectionId = body.entry.productId ?? body.entry.materialId;
      if (!productSelectionId) throw new AppError(400, "PRODUCT_REQUIRED", "Choose a product for this price tier.");
      entryMaterialId = await resolvePriceBookProduct(tx, plantId, productSelectionId, body.entry.uom);
    }
    const row = await tx.priceBook.create({ data: {
      id, plantId, name: body.name, description: body.description || null,
      customerId: body.customerId || null, createdBy: session.userId,
      validFrom: body.validFrom ? new Date(body.validFrom) : null,
      validUntil: body.validUntil ? new Date(body.validUntil) : null,
      ...(body.entry && entryMaterialId ? { entries: { create: { id: uuidv7(), materialId: entryMaterialId, uom: body.entry.uom, minQty: body.entry.minQty, maxQty: body.entry.maxQty, unitPrice: body.entry.unitPrice, discountPct: body.entry.discountPct } } } : {}),
    } });
    await audit(tx, { userId: session.userId, action: "price_book.created", resource: "price_book", resourceId: id });
    return { id: row.id, name: row.name };
  } });
}

export async function addPriceBookEntry(session: SessionUser, priceBookId: string, body: z.infer<typeof priceBookEntrySchema>, key: string | null) {
  if (body.maxQty !== null && body.maxQty !== undefined && body.maxQty <= body.minQty) {
    throw new AppError(400, "INVALID_PRICE_TIER", "Maximum quantity must be greater than minimum quantity.");
  }
  const id = uuidv7();
  return runCommand({ userId: session.userId, route: `inventory.price-books.${priceBookId}.entries.create`, key, run: async (tx) => {
    const book = await tx.priceBook.findFirst({ where: { id: priceBookId, plantId: { in: session.plantIds }, active: true } });
    if (!book) throw new AppError(404, "PRICE_BOOK_NOT_FOUND", "Active price book not found.");
    const productSelectionId = body.productId ?? body.materialId;
    if (!productSelectionId) throw new AppError(400, "PRODUCT_REQUIRED", "Choose a product for this price tier.");
    const materialId = await resolvePriceBookProduct(tx, book.plantId, productSelectionId, body.uom);
    const row = await tx.priceBookEntry.create({ data: { id, priceBookId, materialId, uom: body.uom, minQty: body.minQty, maxQty: body.maxQty, unitPrice: body.unitPrice, discountPct: body.discountPct } });
    await audit(tx, { userId: session.userId, action: "price_book.entry_created", resource: "price_book", resourceId: priceBookId, payload: { entryId: id, materialId } });
    return { id: row.id };
  } });
}

export async function createInvoiceFromDispatchedOrder(session: SessionUser, body: z.infer<typeof invoiceSchema>, key: string | null) {
  const id = uuidv7();
  return runCommand({ userId: session.userId, route: "inventory.invoices.from-dispatched-order", key, serializeRetries: true, run: async (tx) => {
    const order = await tx.salesOrder.findFirst({ where: { id: body.salesOrderId, plantId: { in: session.plantIds }, status: { not: "deleted" } }, include: { customer: true, items: { include: { product: true } } } });
    if (!order) throw new AppError(404, "SALES_ORDER_NOT_FOUND", "Sales order was not found.");
    const already = await tx.customerInvoiceItem.findMany({ where: { salesOrderItemId: { in: order.items.map((item) => item.id) }, invoice: { status: { not: "void" } } }, select: { salesOrderItemId: true, quantity: true } });
    const invoiced = new Map<string, number>();
    for (const line of already) if (line.salesOrderItemId) invoiced.set(line.salesOrderItemId, (invoiced.get(line.salesOrderItemId) ?? 0) + Number(line.quantity));
    const lines = order.items.map((item) => ({ item, qty: Math.max(0, Number(item.qtyDispatched) - (invoiced.get(item.id) ?? 0)) })).filter((line) => line.qty > 0);
    if (!lines.length) throw new AppError(409, "NOTHING_TO_INVOICE", "This order has no dispatched quantities left to invoice.");
    let subtotal = 0, discountTotal = 0, taxTotal = 0;
    const itemData = lines.map(({ item, qty }) => {
      const lineSubtotal = Number((qty * Number(item.unitPrice)).toFixed(2));
      const lineDiscount = Number((lineSubtotal * Number(item.discountPct) / 100).toFixed(2));
      const lineTax = Number(((lineSubtotal - lineDiscount) * Number(item.taxPct) / 100).toFixed(2));
      const lineTotal = Number((lineSubtotal - lineDiscount + lineTax).toFixed(2));
      subtotal += lineSubtotal; discountTotal += lineDiscount; taxTotal += lineTax;
      return { id: uuidv7(), salesOrderItemId: item.id, materialId: item.productId, productCode: item.product.code, productName: item.product.name, quantity: qty, uom: item.uom, unitPrice: item.unitPrice, discountPct: item.discountPct, taxPct: item.taxPct, lineSubtotal, lineDiscount, lineTax, lineTotal };
    });
    const invoiceNumber = await nextNumber(tx, order.plantId, "INV");
    const invoice = await tx.customerInvoice.create({ data: {
      id, plantId: order.plantId, customerId: order.customerId, salesOrderId: order.id, number: invoiceNumber,
      createdBy: session.userId, dueDate: body.dueDate ? new Date(body.dueDate) : null,
      paymentTerms: body.paymentTerms || null, notes: body.notes || null,
      subtotal, discountTotal, taxTotal, total: Number((subtotal - discountTotal + taxTotal).toFixed(2)),
      items: { create: itemData },
    } });
    await audit(tx, { userId: session.userId, action: "invoice.created", resource: "customer_invoice", resourceId: id, payload: { salesOrderId: order.id, invoiceNumber } });
    return { id: invoice.id, number: invoice.number };
  } });
}

export async function recordInvoicePayment(session: SessionUser, invoiceId: string, body: z.infer<typeof paymentSchema>, key: string | null) {
  return runCommand({ userId: session.userId, route: `inventory.invoices.${invoiceId}.payments.create`, key, serializeRetries: true, run: async (tx) => {
    await tx.$queryRaw`SELECT id FROM customer_invoices WHERE id = ${invoiceId}::uuid FOR UPDATE`;
    const invoice = await tx.customerInvoice.findFirst({ where: { id: invoiceId, plantId: { in: session.plantIds } } });
    if (!invoice || invoice.status === "void" || invoice.status === "draft") throw new AppError(404, "INVOICE_NOT_PAYABLE", "Only sent or partially paid invoices can receive a payment.");
    const balance = Number(invoice.total) - Number(invoice.amountPaid) - Number(invoice.amountCredited);
    if (body.amount > balance + 0.001) throw new AppError(409, "PAYMENT_EXCEEDS_BALANCE", "Payment exceeds the outstanding balance.");
    await tx.invoicePayment.create({ data: { id: uuidv7(), invoiceId, amount: body.amount, method: body.method || null, reference: body.reference || null, notes: body.notes || null, recordedBy: session.userId } });
    const amountPaid = Number((Number(invoice.amountPaid) + body.amount).toFixed(2));
    await tx.customerInvoice.update({ where: { id: invoiceId }, data: { amountPaid, status: amountPaid >= Number(invoice.total) ? "paid" : "partial" } });
    await audit(tx, { userId: session.userId, action: "invoice.payment_recorded", resource: "customer_invoice", resourceId: invoiceId, payload: { amount: body.amount, method: body.method ?? "" } });
    return { amountPaid };
  } });
}

export async function markInvoiceSent(session: SessionUser, invoiceId: string, key: string | null) {
  return runCommand({ userId: session.userId, route: `inventory.invoices.${invoiceId}.send`, key, run: async (tx) => {
    const invoice = await tx.customerInvoice.findFirst({ where: { id: invoiceId, plantId: { in: session.plantIds }, status: "draft" } });
    if (!invoice) throw new AppError(404, "INVOICE_NOT_FOUND", "Draft invoice not found.");
    await tx.customerInvoice.update({ where: { id: invoiceId }, data: { status: "sent", sentAt: new Date() } });
    await audit(tx, { userId: session.userId, action: "invoice.sent", resource: "customer_invoice", resourceId: invoiceId });
    return { id: invoiceId, status: "sent" };
  } });
}

export async function updateDraftInvoice(session: SessionUser, invoiceId: string, body: z.infer<typeof invoiceDraftUpdateSchema>, key: string | null) {
  return runCommand({ userId: session.userId, route: `inventory.invoices.${invoiceId}.draft.update`, key, run: async (tx) => {
    await tx.$queryRaw`SELECT id FROM customer_invoices WHERE id = ${invoiceId}::uuid FOR UPDATE`;
    const invoice = await tx.customerInvoice.findFirst({ where: { id: invoiceId, plantId: { in: session.plantIds }, status: "draft" }, include: { items: true } });
    if (!invoice) throw new AppError(404, "DRAFT_INVOICE_NOT_FOUND", "Only a draft invoice can be edited.");
    if (body.items.length !== invoice.items.length || new Set(body.items.map((line) => line.id)).size !== invoice.items.length) {
      throw new AppError(409, "INVOICE_LINES_CHANGED", "Reload the draft invoice before saving its lines.");
    }
    const byId = new Map(invoice.items.map((item) => [item.id, item]));
    const totals = body.items.map((line) => {
      if (!byId.has(line.id)) throw new AppError(400, "INVALID_INVOICE_LINE", "One invoice line does not belong to this invoice.");
      return invoiceLineTotals(line);
    });
    const aggregate = aggregateInvoiceLines(totals);
    for (let i = 0; i < body.items.length; i++) {
      const line = body.items[i]!;
      await tx.customerInvoiceItem.update({ where: { id: line.id }, data: { quantity: line.quantity, unitPrice: line.unitPrice, discountPct: line.discountPct, taxPct: line.taxPct, ...totals[i] } });
    }
    await tx.customerInvoice.update({ where: { id: invoiceId }, data: { ...aggregate, dueDate: body.dueDate ? new Date(body.dueDate) : null, paymentTerms: body.paymentTerms || null, notes: body.notes || null } });
    await audit(tx, { userId: session.userId, action: "invoice.draft_updated", resource: "customer_invoice", resourceId: invoiceId, payload: { total: aggregate.total, itemCount: body.items.length } });
    return { id: invoiceId, ...aggregate };
  } });
}

export async function createCreditNote(session: SessionUser, invoiceId: string, body: z.infer<typeof creditNoteSchema>, key: string | null) {
  return runCommand({ userId: session.userId, route: `inventory.invoices.${invoiceId}.credit-notes.create`, key, serializeRetries: true, run: async (tx) => {
    await tx.$queryRaw`SELECT id FROM customer_invoices WHERE id = ${invoiceId}::uuid FOR UPDATE`;
    const invoice = await tx.customerInvoice.findFirst({ where: { id: invoiceId, plantId: { in: session.plantIds } } });
    if (!invoice || invoice.status === "draft" || invoice.status === "void") throw new AppError(404, "INVOICE_NOT_CREDITABLE", "Only a sent invoice can receive a credit note.");
    const balance = Number(invoice.total) - Number(invoice.amountPaid) - Number(invoice.amountCredited);
    if (body.amount > balance + 0.001) throw new AppError(409, "CREDIT_EXCEEDS_BALANCE", "Credit note exceeds the outstanding invoice balance.");
    const number = await nextNumber(tx, invoice.plantId, "CN");
    const credit = await tx.creditNote.create({ data: { id: uuidv7(), plantId: invoice.plantId, invoiceId, number, amount: body.amount, reason: body.reason, createdBy: session.userId } });
    const amountCredited = Number((Number(invoice.amountCredited) + body.amount).toFixed(2));
    const remaining = Number(invoice.total) - Number(invoice.amountPaid) - amountCredited;
    await tx.customerInvoice.update({ where: { id: invoiceId }, data: { amountCredited, status: remaining <= 0 ? (Number(invoice.amountPaid) > 0 ? "partial" : "credited") : invoice.status } });
    await audit(tx, { userId: session.userId, action: "invoice.credit_note_issued", resource: "customer_invoice", resourceId: invoiceId, payload: { creditNoteId: credit.id, number, amount: body.amount } });
    return { id: credit.id, number, amountCredited };
  } });
}

export async function createRecurringInvoiceTemplate(session: SessionUser, invoiceId: string, body: z.infer<typeof recurringTemplateSchema>, key: string | null) {
  const templateId = uuidv7();
  return runCommand({ userId: session.userId, route: `inventory.invoices.${invoiceId}.recurring.create`, key, run: async (tx) => {
    const source = await tx.customerInvoice.findFirst({ where: { id: invoiceId, plantId: { in: session.plantIds }, status: { in: ["sent", "partial", "paid"] } }, include: { items: true } });
    if (!source) throw new AppError(404, "INVOICE_NOT_RECURRABLE", "Create a recurring schedule from a sent invoice.");
    if (!source.items.length) throw new AppError(409, "INVOICE_HAS_NO_LINES", "This invoice has no lines to repeat.");
    const nextRunAt = new Date(body.nextRunAt);
    const endAt = body.endAt ? new Date(body.endAt) : null;
    if (endAt && endAt < nextRunAt) throw new AppError(400, "INVALID_END_DATE", "End date must be on or after the first run date.");
    const template = await tx.recurringInvoiceTemplate.create({ data: {
      id: templateId, plantId: source.plantId, customerId: source.customerId, name: body.name,
      frequency: body.frequency, intervalCount: body.intervalCount, nextRunAt, endAt,
      notes: source.notes, paymentTerms: source.paymentTerms, createdBy: session.userId,
      items: { create: source.items.map((item) => ({ id: uuidv7(), materialId: item.materialId, productCode: item.productCode, productName: item.productName, description: item.description, quantity: item.quantity, uom: item.uom, unitPrice: item.unitPrice, discountPct: item.discountPct, taxPct: item.taxPct })) },
    } });
    await audit(tx, { userId: session.userId, action: "invoice.recurring_created", resource: "recurring_invoice_template", resourceId: template.id, payload: { sourceInvoiceId: invoiceId, frequency: body.frequency } });
    return { id: template.id, name: template.name };
  } });
}

export async function runRecurringInvoice(session: Pick<SessionUser, "userId" | "plantIds">, templateId: string, key: string | null) {
  return runCommand({ userId: session.userId, route: `inventory.recurring-invoices.${templateId}.run`, key, serializeRetries: true, run: async (tx) => {
    await tx.$queryRaw`SELECT id FROM recurring_invoice_templates WHERE id = ${templateId}::uuid FOR UPDATE`;
    const template = await tx.recurringInvoiceTemplate.findFirst({ where: { id: templateId, plantId: { in: session.plantIds }, active: true }, include: { items: true } });
    if (!template) throw new AppError(404, "RECURRING_TEMPLATE_NOT_FOUND", "Active recurring invoice template not found.");
    const due = new Date(template.nextRunAt);
    const today = new Date(); today.setUTCHours(0, 0, 0, 0);
    if (due > today) throw new AppError(409, "RECURRING_INVOICE_NOT_DUE", `Next invoice is scheduled for ${due.toISOString().slice(0, 10)}.`);
    if (template.endAt && due > template.endAt) throw new AppError(409, "RECURRING_SCHEDULE_ENDED", "The recurring schedule has ended.");
    const itemData = template.items.map((item) => ({ id: uuidv7(), materialId: item.materialId, productCode: item.productCode, productName: item.productName, description: item.description, quantity: item.quantity, uom: item.uom, unitPrice: item.unitPrice, discountPct: item.discountPct, taxPct: item.taxPct, ...invoiceLineTotals({ quantity: Number(item.quantity), unitPrice: Number(item.unitPrice), discountPct: Number(item.discountPct), taxPct: Number(item.taxPct) }) }));
    const aggregate = aggregateInvoiceLines(itemData);
    const number = await nextNumber(tx, template.plantId, "INV");
    const invoice = await tx.customerInvoice.create({ data: { id: uuidv7(), plantId: template.plantId, customerId: template.customerId, recurringTemplateId: template.id, number, createdBy: session.userId, paymentTerms: template.paymentTerms, notes: template.notes, invoiceDate: due, ...aggregate, items: { create: itemData } } });
    const following = nextRecurringDate(due, template.frequency as "weekly" | "monthly" | "yearly", template.intervalCount);
    const active = !template.endAt || following <= template.endAt;
    await tx.recurringInvoiceTemplate.update({ where: { id: template.id }, data: { nextRunAt: following, active } });
    await audit(tx, { userId: session.userId, action: "invoice.recurring_generated", resource: "customer_invoice", resourceId: invoice.id, payload: { templateId, invoiceNumber: number } });
    return { id: invoice.id, number, nextRunAt: following.toISOString().slice(0, 10), active };
  } });
}

export async function toggleRecurringInvoiceSchedule(session: SessionUser, templateId: string, active: boolean, key: string | null) {
  return runCommand({ userId: session.userId, route: `inventory.recurring-invoices.${templateId}.toggle`, key, run: async (tx) => {
    const template = await tx.recurringInvoiceTemplate.findFirst({ where: { id: templateId, plantId: { in: session.plantIds } } });
    if (!template) throw new AppError(404, "RECURRING_TEMPLATE_NOT_FOUND", "Recurring invoice schedule not found.");
    if (active && template.endAt && template.endAt < template.nextRunAt) {
      throw new AppError(409, "RECURRING_SCHEDULE_ENDED", "This schedule reached its end date and cannot be resumed.");
    }
    const updated = await tx.recurringInvoiceTemplate.update({ where: { id: templateId }, data: { active } });
    await audit(tx, { userId: session.userId, action: active ? "invoice.recurring_resumed" : "invoice.recurring_paused", resource: "recurring_invoice_template", resourceId: templateId });
    return { id: updated.id, active: updated.active };
  } });
}

