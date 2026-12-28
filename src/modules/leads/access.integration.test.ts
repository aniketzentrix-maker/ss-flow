import { randomUUID as id } from "node:crypto";
import assert from "node:assert/strict";
import test from "node:test";
import type { SessionUser } from "@/lib/auth/session";
import { prisma } from "@/db";
import { listNotifications, unreadCount } from "@/lib/queries";
import { transferLead, transferOptions } from "./transfer";
import { leadDetail, listLeads, leadDashboardStats } from "./queries";
import { existingLeadSession } from "./lead-permission";
import { itemPricingVersion } from "./quotations/pricing-guard";
import { deleteLeadItem } from "./commands";
import { reviseQuotation } from "./quotations/commands";
import { canRemoveProduct } from "./remove-product";
import { addLeadItems, updateLeadItems } from "./commands";
import { AppError } from "@/lib/errors";
import { createQuotationDraft, updateQuotationDraft, sendQuotation, approveQuotation, requestQuotationPricingApproval, updatePendingOfferRates } from "./quotations/commands";
import { quotationDetail } from "./quotations/queries";
import { reportLeadAnalytics } from "./reports";

// Run against a disposable local database with the current Prisma schema.
test("private leads, selective transfer, approval and revocation", {
  skip: process.env.LEAD_ACCESS_TEST !== "1",
}, async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "127.0.0.1");
  const plantId = id();
  const leadId = id();
  const itemId = id();
  const quoteId = id();
  await prisma.plant.create({ data: { id: plantId, code: id(), name: "Test plant" } });
  async function staff(name: string, role = "sales"): Promise<SessionUser> {
    const userId = id();
    const employeeId = id();
    const email = userId + "@example.invalid";
    await prisma.user.create({ data: {
      id: userId, email, name, passwordHash: "disabled",
      employee: { create: { id: employeeId, plantId, name, code: id(), loginEnabled: true } },
      plantAccess: { create: { plantId } },
    } });
    return { userId, name, email, employeeId, roles: new Set([role]), plantIds: [plantId],
      permissions: new Set(["lead.view", "lead.manage", "quotation.approve"]) };
  }
  const owner = await staff("Neelam");
  const other = await staff("Harish");
  const viewer = await staff("Recipient");
  const manager = await staff("Manager", "manager");
  const admin = await staff("Admin", "admin");
  const common = { plantId, customerName: "Private enquiry", phone: "12345", source: "PHONE" };
  await prisma.lead.create({ data: {
    ...common, id: leadId, leadNumber: "L-1", createdById: owner.userId, assigneeId: other.employeeId,
    items: { create: { id: itemId, quantity: 1, itemDescription: "Sheet", priceOffered: 150 } },
  } });
  await prisma.lead.create({ data: {
    ...common, id: id(), leadNumber: "L-2", createdById: other.userId,
  } });
  const filters = { plantIds: [plantId], q: "Private" };
  const version = async () => (await leadDetail(leadId, owner))!.updatedAt.toISOString();
  const readItem = () => prisma.leadItem.findUniqueOrThrow({ where: { id: itemId } });
  const price = async (s: SessionUser) => updateLeadItems(s, leadId, { items: [{ id: itemId, pricingVersion: itemPricingVersion(await readItem()), quantity: "1", priceOffered: "130" }] }, id());
  assert.equal((await listLeads(owner, filters)).total, 1);
  assert.equal((await listLeads(other, filters)).total, 1);
  assert.equal((await listLeads(admin, filters)).total, 2);
  assert.equal((await listLeads(manager, filters)).total, 0);
  assert.equal((await leadDashboardStats(other, [plantId])).byStatus.NEW, 1);
  assert.equal(await leadDetail(leadId, other), null);
  assert.equal(await leadDetail(leadId, { ...admin, plantIds: [id()] }), null);
  await assert.rejects(price(other), { status: 404 });
  await assert.rejects(transferLead(admin, leadId, { employeeIds: [], updatedAt: await version() }, id()), { status: 403 });
  const initial = await version();
  const employeeIds = [other.employeeId!, viewer.employeeId!];
  await assert.rejects(transferLead(owner, leadId, { employeeIds: [...employeeIds, id()], updatedAt: initial }, id()), { status: 400 });
  assert.equal(await leadDetail(leadId, other), null);
  await transferLead(owner, leadId, { employeeIds, updatedAt: initial }, id());
  assert.equal((await transferOptions(plantId, owner.userId, [other.userId, viewer.userId])).filter(e => e.selected).length, 2);
  assert.equal((await listLeads(other, filters)).total, 2);
  assert.ok(await leadDetail(leadId, owner, "manage"));
  const scoped = existingLeadSession({ ...viewer, permissions: new Set(["lead.view"]), hasReceivedLeads: true }, "lead.manage");
  assert.equal((await listLeads(scoped, filters)).total, 1);
  assert.equal((await reportLeadAnalytics({ session: scoped, plantIds: [plantId] })).totals.leads, 1);
  assert.equal(await unreadCount(scoped), 1);
  assert.equal((await listNotifications(scoped))[0].href, "/leads/" + leadId);
  await price(scoped);
  assert.equal((await prisma.leadItem.findUniqueOrThrow({ where: { id: itemId } })).priceOffered?.toString(), "130");
  await assert.rejects(transferLead(other, leadId, { employeeIds: [], updatedAt: await version() }, id()), { status: 403 });
  await assert.rejects(transferLead(owner, leadId, { employeeIds: [], updatedAt: initial }, id()), { status: 409 });
  await prisma.quotation.create({ data: {
    id: quoteId, leadId, plantId, quotationNumber: "Q-1", groupId: id(), createdById: owner.userId,
    approvalRequired: true,
    freightAmount: 10, paymentTerms: "On delivery",
    validUntil: new Date(Date.now() + 86400000),
    items: { create: { id: id(), leadItemId: itemId, rate: 130, qty: 1, amount: 130 } },
  } });
  await prisma.employee.update({
    where: { id: other.employeeId! }, data: { supervisorId: manager.employeeId },
  });
  assert.equal(await quotationDetail(quoteId, manager), null);
  const request = await requestQuotationPricingApproval(other, quoteId, id(), (await quotationDetail(quoteId, other))!.updatedAt.toISOString());
  assert.equal(request.approver.userId, manager.userId);
  const pendingQuote = await quotationDetail(quoteId, manager);
  assert.ok(pendingQuote);
  const review = {
    updatedAt: pendingQuote.updatedAt.toISOString(),
    items: [{ id: pendingQuote.items[0].id, rate: "145.50" }],
  };
  await assert.rejects(price(manager), { status: 404 });
  await assert.rejects(updatePendingOfferRates(other, quoteId, review, id()), { status: 404 });
  await assert.rejects(updatePendingOfferRates(await staff("Other manager", "manager"), quoteId, review, id()), { status: 404 });
  await assert.rejects(updatePendingOfferRates(manager, quoteId, {
    ...review, items: [{ id: id(), rate: "125" }],
  }, id()), { status: 400 });
  await assert.rejects(updatePendingOfferRates(manager, quoteId, {
    ...review, items: [{ ...review.items[0], rate: "0" }],
  }, id()), { status: 400 });
  const saveKey = id();
  await updatePendingOfferRates(manager, quoteId, review, saveKey);
  await updatePendingOfferRates(manager, quoteId, review, saveKey);
  const revised = await quotationDetail(quoteId, manager);
  assert.ok(revised);
  assert.equal(revised.items[0].rate.toString(), "145.5");
  assert.equal(revised.items[0].amount.toString(), "145.5");
  assert.equal(revised.total.toFixed(2), "183.49");
  assert.equal(revised.paymentTerms, "On delivery");
  assert.equal(revised.pendingApproverUserId, manager.userId);
  assert.equal(revised.approvedAt, null);
  assert.equal((await prisma.leadItem.findUniqueOrThrow({ where: { id: itemId } })).priceOffered?.toString(), "145.5");
  await assert.rejects(updatePendingOfferRates(manager, quoteId, review, id()), { status: 409 });
  await assert.rejects(approveQuotation(manager, quoteId, id(), review.updatedAt), { status: 409 });
  const currentReview = { ...review, updatedAt: revised.updatedAt.toISOString() };
  await updatePendingOfferRates(manager, quoteId, currentReview, id());
  const alerts = (await listNotifications(other)).filter(n => n.title === "Price changed on L-1");
  assert.equal(alerts.length, 1);
  assert.match(alerts[0].body, /Manager.*L-1.*Sheet.*₹130\.00 → ₹145\.50/);
  assert.equal(alerts[0].href, "/leads/" + leadId + "?quotation=" + quoteId);
  assert.equal((await listNotifications(owner)).filter(n => n.title === "Price changed on L-1").length, 0);
  await approveQuotation(manager, quoteId, id(), currentReview.updatedAt);
  await assert.rejects(updatePendingOfferRates(manager, quoteId, currentReview, id()), { status: 404 });
  assert.equal(await leadDetail(leadId, manager), null);
  await transferLead(owner, leadId, { employeeIds: [other.employeeId!], updatedAt: await version() }, id());
  assert.ok(await leadDetail(leadId, other));
  assert.equal(await leadDetail(leadId, scoped), null);
  assert.equal(await quotationDetail(quoteId, scoped), null);
  assert.equal((await listNotifications({ ...scoped })).length, 0);
  assert.equal(await unreadCount({ ...scoped }), 0);
  await assert.rejects(price(scoped), { status: 404 });
  await transferLead(owner, leadId, { employeeIds: [], updatedAt: await version() }, id());
  assert.equal(await leadDetail(leadId, other), null);
  assert.ok(await leadDetail(leadId, owner));

  // A stale manager tab must never replace a newer employee price.
  const lead = id(), item = id();
  await prisma.employee.update({ where: { id: owner.employeeId! }, data: { supervisorId: manager.employeeId } });
  await prisma.lead.create({ data: {
    ...common, id: lead, leadNumber: "L-3", createdById: owner.userId,
    items: { create: { id: item, quantity: 2, uom: "KG", pricingBasis: "PER_KG",
      itemDescription: "Sheet", priceOffered: 150, marketPrice: 150, targetPrice: 150 } },
  } });
  const { id: q } = await createQuotationDraft(owner, lead, {}, id());
  const quote = () => prisma.quotation.findUniqueOrThrow({ where: { id: q }, include: { items: true } });
  const product = () => prisma.leadItem.findUniqueOrThrow({ where: { id: item } });
  const requestPrice = async () => requestQuotationPricingApproval(owner, q, id(), (await quote()).updatedAt.toISOString());
  const reviewPrice = async (rate: string) => {
    const current = await quote();
    return { updatedAt: current.updatedAt.toISOString(), items: [{ id: current.items[0].id, rate }] };
  };
  const alertList = async () => (await listNotifications(owner)).filter(n => n.title === "Price changed on L-3");
  async function confirm(action: () => Promise<unknown>, message: RegExp) {
    let token = "";
    await assert.rejects(action, e => {
      assert.ok(e instanceof AppError);
      assert.equal(e.code, "CONFIRM_APPROVAL_RESET");
      assert.match(e.message, message);
      token = (e.details as { token: string }).token;
      return true;
    });
    assert.ok(token);
    return token;
  }

  await requestPrice();
  const old = await reviewPrice("145");
  const initialVersion = itemPricingVersion(await product());
  const edit = (confirmReset?: string) => updateLeadItems(owner, lead, {
    items: [{ id: item, quantity: "2", priceOffered: "160", pricingVersion: initialVersion }], confirmReset,
  }, id());
  await updateLeadItems(owner, lead, {
    items: [{ id: item, quantity: "2.000", notes: "Follow up", pricingVersion: initialVersion }],
  }, id());
  assert.equal((await quote()).updatedAt.toISOString(), old.updatedAt);
  const token = await confirm(edit, /cancel the pending price request/);
  assert.equal((await product()).priceOffered?.toString(), "150");
  assert.equal((await quote()).pendingApproverUserId, manager.userId);
  await edit(token);
  assert.equal((await product()).priceOffered?.toString(), "160");
  const reset = await quote();
  assert.equal(reset.items[0].rate.toString(), "160");
  assert.equal(reset.subtotal.toString(), "320");
  assert.equal(reset.approvalRequestedById, null);
  assert.equal(reset.pendingApproverUserId, null);
  assert.equal(await leadDetail(lead, manager), null);
  await assert.rejects(updatePendingOfferRates(manager, q, old, id()), { status: 404 });
  await assert.rejects(approveQuotation(manager, q, id(), old.updatedAt), { status: 404 });
  await assert.rejects(requestQuotationPricingApproval(owner, q, id(), old.updatedAt), { status: 409 });
  assert.equal((await alertList()).length, 0);
  await requestPrice();
  await assert.rejects(updatePendingOfferRates(manager, q, old, id()), { status: 409 });
  await assert.rejects(approveQuotation(manager, q, id(), old.updatedAt), { status: 409 });
  const beforeManager = itemPricingVersion(await product());
  const current = await reviewPrice("145");
  await updatePendingOfferRates(manager, q, current, id());
  assert.equal((await product()).priceOffered?.toString(), "145");
  assert.equal((await alertList()).length, 1);
  assert.match((await alertList())[0].body, /160\.00.*145\.00/);
  await assert.rejects(updateLeadItems(owner, lead, {
    items: [{ id: item, quantity: "2", priceOffered: "165", pricingVersion: beforeManager }],
  }, id()), { status: 409 });
  await approveQuotation(manager, q, id(), (await quote()).updatedAt.toISOString());
  const quantityEdit = async (confirmReset?: string) => updateLeadItems(owner, lead, {
    items: [{ id: item, quantity: "3", pricingVersion: itemPricingVersion(await product()) }], confirmReset,
  }, id());
  await quantityEdit(await confirm(quantityEdit, /remove price approval/));
  assert.equal((await quote()).approvedAt, null);
  assert.equal((await quote()).subtotal.toString(), "435");

  // Simulate a legacy draft whose lead changed before reset protection was deployed.
  await requestPrice();
  const mismatch = await reviewPrice("120");
  await prisma.leadItem.update({ where: { id: item }, data: { priceOffered: "170" } });
  await assert.rejects(updatePendingOfferRates(manager, q, mismatch, id()), { status: 409 });
  await assert.rejects(approveQuotation(manager, q, id(), mismatch.updatedAt), { status: 409 });
  assert.equal((await product()).priceOffered?.toString(), "170");
  const sync = (confirmReset?: string) => updateQuotationDraft(owner, q, {
    syncFromLead: true, updatedAt: mismatch.updatedAt, confirmReset,
  }, id());
  await sync(await confirm(sync, /cancel the pending price request/));
  assert.equal((await quote()).items[0].rate.toString(), "170");

  await requestPrice();
  const pending = await reviewPrice("135");
  const base = itemPricingVersion(await product());
  const change = (confirmReset?: string) => updateLeadItems(owner, lead, {
    items: [{ id: item, pricingVersion: base, quantity: "3", priceOffered: "180" }], confirmReset,
  }, id());
  const confirmed = await confirm(change, /cancel the pending price request/);
  const results = await Promise.allSettled([
    change(confirmed), updatePendingOfferRates(manager, q, pending, id()),
  ]);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  const winner = results[0].status === "fulfilled" ? "180" : "135";
  assert.equal((await product()).priceOffered?.toString(), winner);
  assert.equal((await quote()).items[0].rate.toString(), winner);

  if (!(await quote()).pendingApproverUserId) await requestPrice();
  const draftVersion = (await quote()).updatedAt.toISOString();
  const draftEdit = (confirmReset?: string) => updateQuotationDraft(owner, q, {
    updatedAt: draftVersion, confirmReset,
    items: [{ leadItemId: item, qty: "3", rate: "190", listRate: "200", uom: "KG", pricingBasis: "PER_KG" }],
  }, id());
  await draftEdit(await confirm(draftEdit, /cancel the pending price request/));
  assert.equal((await product()).priceOffered?.toString(), "190");
  assert.equal((await quote()).pendingApproverUserId, null);
  await assert.rejects(draftEdit(), { status: 409 });
  await requestPrice();
  const remarks = (await quote()).updatedAt.toISOString();
  await updateQuotationDraft(owner, q, {
    updatedAt: remarks, notes: "Call after lunch",
    items: [{ leadItemId: item, qty: "3.00", rate: "190.00", listRate: "200", uom: "KG", pricingBasis: "PER_KG" }],
  }, id());
  assert.equal((await quote()).pendingApproverUserId, manager.userId);
  const add = (confirmReset?: string) => addLeadItems(owner, lead, {
    items: [{ itemDescription: "Sheet B", quantity: "1", priceOffered: "90", marketPrice: "100", uom: "KG" }],
    confirmReset,
  }, id());
  const addToken = await confirm(add, /cancel the pending price request/);
  assert.equal(await prisma.leadItem.count({ where: { leadId: lead } }), 1);
  await add(addToken);
  assert.equal((await quote()).items.length, 2);
  assert.equal((await quote()).pendingApproverUserId, null);
  const second = await prisma.leadItem.findFirstOrThrow({ where: { leadId: lead, id: { not: item } } });
  const order = { status: "CONVERTED", salesOrderId: id(), result: "SUCCESS" };
  const lines = [await product(), second];
  const ordered = [{ specs: { leadItemId: item } }];
  assert.equal(canRemoveProduct(order, lines, ordered, item), false);
  assert.equal(canRemoveProduct(order, lines, ordered, second.id), true);
  assert.equal(canRemoveProduct(order, lines, [{ specs: {} }], second.id), false);
  const leadVersion = async () => (await prisma.lead.findUniqueOrThrow({ where: { id: lead } })).updatedAt.toISOString();
  const removal = { itemId: second.id, pricingVersion: itemPricingVersion(second),
    reason: "  Customer only wants Sheet  ", updatedAt: await leadVersion() };
  await assert.rejects(deleteLeadItem(owner, lead, { ...removal, reason: "  " }, id()), { status: 400 });
  await assert.rejects(deleteLeadItem(manager, lead, removal, id()), { status: 404 });
  await assert.rejects(deleteLeadItem(other, lead, removal, id()), { status: 404 });
  await assert.rejects(deleteLeadItem(owner, lead, { ...removal, pricingVersion: "old" }, id()), { status: 409 });
  const removeKey = id();
  const remove = (confirmReset?: string) => deleteLeadItem(owner, lead, { ...removal, confirmReset }, removeKey);
  const beforeDelete = await quote();
  const deletionToken = await confirm(remove, /cancel the pending price request/);
  assert.deepEqual(await quote(), beforeDelete);
  await remove(deletionToken);
  await remove(deletionToken);
  const afterDelete = await quote();
  assert.deepEqual(afterDelete.items, beforeDelete.items.filter(line => line.leadItemId === item));
  assert.equal(afterDelete.subtotal.toString(), afterDelete.items[0].amount.toString());
  assert.equal(afterDelete.pendingApproverUserId, null);
  assert.equal(await prisma.leadItem.findUnique({ where: { id: second.id } }), null);
  const log = await prisma.auditEvent.findMany({ where: { resourceId: lead, action: "lead.item_deleted" } });
  assert.equal(log.length, 1);
  assert.equal(log[0].userId, owner.userId);
  assert.equal(log[0].reason, "Customer only wants Sheet");
  assert.equal(await prisma.leadActivity.count({ where: { leadId: lead, activityType: "product_deleted" } }), 1);
  await assert.rejects(deleteLeadItem(owner, lead, { ...removal, updatedAt: await leadVersion(),
    itemId: item, pricingVersion: itemPricingVersion(await product()) }, id()), { status: 409 });
  await add();
  await requestPrice();
  await requestPrice();
  const updateSpec = async (confirmReset?: string) => updateLeadItems(owner, lead, {
    items: [{ id: item, quantity: "3", grade: "304", pricingVersion: itemPricingVersion(await product()) }],
    confirmReset,
  }, id());
  await updateSpec(await confirm(updateSpec, /cancel the pending price request/));
  assert.equal((await quote()).pendingApproverUserId, null);
  assert.equal((await quote()).items.length, 2);
  await assert.rejects(sendQuotation(owner, q, { sentVia: "MANUAL" }, id()), { code: "APPROVAL_REQUIRED" });
  await requestPrice();
  await assert.rejects(requestPrice(), { status: 409 });
  const changeUnit = async (confirmReset?: string) => updateLeadItems(owner, lead, {
    items: [{ id: item, quantity: "3", uom: "PCS", pricingBasis: "PER_PIECE", pricingVersion: itemPricingVersion(await product()) }],
    confirmReset,
  }, id());
  await changeUnit(await confirm(changeUnit, /cancel the pending price request/));
  assert.equal((await quote()).pendingApproverUserId, null);
  assert.equal((await quote()).items.find(i => i.leadItemId === item)?.pricingBasis, "PER_PIECE");
  assert.equal((await sendQuotation(admin, q, { sentVia: "MANUAL" }, id())).status, "SENT");
  const originalSent = await quote();
  await updateLeadItems(owner, lead, {
    items: [{ id: item, quantity: "3", priceOffered: "195", pricingVersion: itemPricingVersion(await product()) }],
  }, id());
  assert.deepEqual(await quote(), originalSent);
  const extra = await prisma.leadItem.findFirstOrThrow({ where: { leadId: lead, id: { not: item } } });
  await deleteLeadItem(owner, lead, { ...removal, itemId: extra.id,
    updatedAt: await leadVersion(), pricingVersion: itemPricingVersion(extra) }, id());
  const archived = await quote();
  assert.equal(archived.items.length, 2);
  assert.equal(archived.sentDocumentHtml, originalSent.sentDocumentHtml);
  assert.equal(archived.total.toString(), originalSent.total.toString());
  await reviseQuotation(owner, q, id());
  const reopened = await quote();
  assert.deepEqual(reopened.items.map(i => i.leadItemId), [item]);
  assert.equal(reopened.approvedAt, null);
  assert.equal(reopened.subtotal.toString(), reopened.items[0].amount.toString());
});
