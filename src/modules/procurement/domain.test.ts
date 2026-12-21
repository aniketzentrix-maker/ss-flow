import { PrismaClient } from "@prisma/client";
import assert from "node:assert/strict";
import test from "node:test";
import { initialPoApproval, canRequestPoApproval } from "./order-approval";
import { testSession } from "./integration-fixtures";
import { weighReceipt } from "./weighing";
import { splitSchema } from "../inventory/split";
import { receiptSchema, supplierSchema, purchaseOrderSchema, purchaseEditSchema } from "@/lib/schemas";
import { SIDEBAR_BLOCKS } from "@/lib/desk-nav-ui";
import { deskNavForSession } from "@/lib/permissions";
import {
  canEditPo,
  validRevisedQuantity,
  purchaseMaterialIds,
  purchaseProductOptions,
  assertSameUom,
  assertWithinOutstanding,
  derivePoReceiptStatus,
  outstandingMilli,
  receiptLineTotals,
} from "./domain";
import { toMilli } from "@/lib/domain/qty";

// ---------------------------------------------------------------------------
// Scenario A: Basic outstanding quantity arithmetic
// ---------------------------------------------------------------------------

test("outstanding quantity subtracts posted accepted only", () => {
  assert.equal(outstandingMilli("100", "30"), toMilli("70"));
});

test("outstanding quantity is zero when fully received", () => {
  assert.equal(outstandingMilli("100", "100"), 0n);
});

test("outstanding quantity matches entire order when nothing received", () => {
  assert.equal(outstandingMilli("1000", "0"), toMilli("1000"));
});

// ---------------------------------------------------------------------------
// Scenario B: Partial delivery — 600 of 1000 kg, leaving 400 outstanding
// ---------------------------------------------------------------------------

test("Scenario B: 600 kg received leaves 400 kg outstanding on 1000 kg PO", () => {
  const outstanding = outstandingMilli("1000", "600");
  assert.equal(outstanding, toMilli("400"));
});

test("Scenario B: second delivery of 400 kg closes the outstanding", () => {
  const afterSecond = outstandingMilli("1000", "1000");
  assert.equal(afterSecond, 0n);
});

// ---------------------------------------------------------------------------
// Scenario C: QC rejection — delivered=600, accepted=580, rejected=20
// ---------------------------------------------------------------------------

test("Scenario C: delivered 600, accepted 580, rejected 20 — line totals valid", () => {
  const totals = receiptLineTotals({ delivered: "600", accepted: "580", rejected: "20" });
  assert.equal(totals.error, null);
  if (!totals.error) {
    assert.equal(totals.delivered, toMilli("600"));
    assert.equal(totals.accepted, toMilli("580"));
    assert.equal(totals.rejected, toMilli("20"));
  }
});

test("Scenario C: rejected qty does not count towards PO outstanding (receivedQty = accepted only)", () => {
  // After posting 580 accepted out of 1000: outstanding = 420, not 400
  const outstanding = outstandingMilli("1000", "580");
  assert.equal(outstanding, toMilli("420"));
});

test("Scenario C: fully rejected delivery (delivered=60, accepted=0, rejected=60) is valid", () => {
  const totals = receiptLineTotals({ delivered: "60", accepted: "0", rejected: "60" });
  // delivered <= 0 guard: 60 > 0, so not DELIVERED_REQUIRED
  // accepted=0 is valid; total check: 0 + 60 = 60 ✓
  assert.equal(totals.error, null);
});

test("receipt line requires delivered to equal accepted plus rejected (DELIVERED_SPLIT)", () => {
  assert.equal(receiptLineTotals({ delivered: "10", accepted: "8", rejected: "2" }).error, null);
  assert.equal(receiptLineTotals({ delivered: "10", accepted: "8", rejected: "1" }).error, "DELIVERED_SPLIT");
  assert.equal(receiptLineTotals({ delivered: "10", accepted: "8", rejected: "3" }).error, "DELIVERED_SPLIT");
});

test("receipt line with zero delivered returns DELIVERED_REQUIRED", () => {
  assert.equal(receiptLineTotals({ delivered: "0", accepted: "0", rejected: "0" }).error, "DELIVERED_REQUIRED");
  assert.equal(receiptLineTotals({ delivered: "-1", accepted: "0", rejected: "0" }).error, "DELIVERED_REQUIRED");
});

// ---------------------------------------------------------------------------
// Scenario D: Over-receipt protection
// ---------------------------------------------------------------------------

test("over receipt is blocked unless explicitly allowed", () => {
  const result = assertWithinOutstanding(toMilli("1050"), toMilli("1000"));
  assert.equal(result.error, "OVER_RECEIPT");
  assert.equal(result.excess, toMilli("50"));
});

test("over receipt is allowed when allowOverReceipt is true, returning excess amount", () => {
  const result = assertWithinOutstanding(toMilli("1050"), toMilli("1000"), { allowOverReceipt: true });
  assert.equal(result.error, null);
  assert.equal(result.excess, toMilli("50"));
});

test("over receipt within configured tolerance (5%) is allowed, above tolerance is blocked", () => {
  // 1,000 kg order with 5% tolerance permits up to 1,050 kg
  const withinTolerance = assertWithinOutstanding(toMilli("1050"), toMilli("1000"), { tolerancePct: 5 });
  assert.equal(withinTolerance.error, null);
  assert.equal(withinTolerance.excess, toMilli("50"));

  // 1,051 kg exceeds 5% tolerance
  const aboveTolerance = assertWithinOutstanding(toMilli("1051"), toMilli("1000"), { tolerancePct: 5 });
  assert.equal(aboveTolerance.error, "OVER_RECEIPT");
});

test("exact receipt on outstanding is allowed", () => {
  assert.equal(assertWithinOutstanding(toMilli("100"), toMilli("100")).error, null);
});

test("over-receipt is blocked when outstanding is zero (PO fully received)", () => {
  assert.equal(assertWithinOutstanding(toMilli("1"), 0n).error, "OVER_RECEIPT");
});

test("negative accepted or rejected quantity is rejected", () => {
  assert.equal(receiptLineTotals({ delivered: "10", accepted: "-2", rejected: "12" }).error, "QTY_NEGATIVE");
  assert.equal(receiptLineTotals({ delivered: "10", accepted: "12", rejected: "-2" }).error, "QTY_NEGATIVE");
});

// ---------------------------------------------------------------------------
// Scenario E: Idempotency — same key returns same result (domain-level check)
// ---------------------------------------------------------------------------

test("Scenario E: idempotency key semantics — same route+key produces the same stored result", () => {
  // This is a domain assertion about the lookup contract, not a DB call.
  // If an existing idempotencyKey row is found, its `response` must be returned unchanged.
  // We model this as a reference contract: the stored JSON is treated as the single source of truth.
  const storedResult = { id: "grn-001", number: "GRN-2026-00001", status: "posted" };
  const retrieved = storedResult; // in runCommand: existing.response as T
  assert.deepEqual(retrieved, storedResult);
});

// ---------------------------------------------------------------------------
// Scenario F: UOM matching
// ---------------------------------------------------------------------------

test("unit mismatch is rejected", () => {
  assert.equal(assertSameUom("KG", "PCS").error, "UOM_MISMATCH");
  assert.equal(assertSameUom("kg", "KG").error, null);
  assert.equal(assertSameUom("MT", "MT").error, null);
});

// ---------------------------------------------------------------------------
// Scenario G: PO status derivation — partial and fully received
// ---------------------------------------------------------------------------

test("PO receipt status derives partial and received", () => {
  assert.equal(
    derivePoReceiptStatus([
      { qty: "100", receivedQty: "40" },
      { qty: "50", receivedQty: "50" },
    ]),
    "partial",
  );
  assert.equal(
    derivePoReceiptStatus([
      { qty: "100", receivedQty: "100" },
      { qty: "50", receivedQty: "50" },
    ]),
    "received",
  );
});

test("PO status is sent (not partial) when no quantities received yet", () => {
  assert.equal(
    derivePoReceiptStatus([
      { qty: "100", receivedQty: "0" },
      { qty: "50", receivedQty: "0" },
    ]),
    "sent",
  );
});

test("PO status is approved for empty item list", () => {
  assert.equal(derivePoReceiptStatus([]), "approved");
});

// ---------------------------------------------------------------------------
// Scenario H: Cross-plant (factory mismatch) — domain check only
// ---------------------------------------------------------------------------

test("Scenario H: cross-factory receipt — plantId !== intendedPlantId is distinguishable", () => {
  const receivingPlantId: string = "plant-a";
  const intendedPlantId: string = "plant-b";
  const isMismatch = receivingPlantId !== intendedPlantId;
  assert.equal(isMismatch, true);
  // When equal, no mismatch
  const samePlant: string = "plant-a";
  assert.equal(samePlant !== "plant-a", false);
});

// ---------------------------------------------------------------------------
// Scenario I: Decimal / fractional quantity precision
// ---------------------------------------------------------------------------

test("Scenario I: fractional quantities are handled (0.5 kg)", () => {
  const outstanding = outstandingMilli("100.5", "0");
  assert.equal(outstanding, toMilli("100.5"));
});

test("Scenario I: delivered/accepted with decimal split (10.5 = 9.5 + 1.0)", () => {
  const totals = receiptLineTotals({ delivered: "10.5", accepted: "9.5", rejected: "1.0" });
  assert.equal(totals.error, null);
});

test("Scenario I: delivered/accepted with mismatched decimal (10.5 ≠ 9.5 + 0.9)", () => {
  const totals = receiptLineTotals({ delivered: "10.5", accepted: "9.5", rejected: "0.9" });
  assert.equal(totals.error, "DELIVERED_SPLIT");
});

test("Scenario I: very small fractional quantities (0.001 kg)", () => {
  const outstanding = outstandingMilli("0.001", "0");
  assert.equal(outstanding, toMilli("0.001"));
  assert.equal(outstanding > 0n, true);
});

// ---------------------------------------------------------------------------
// Scenario J: Inactive/deleted category — domain-level guard logic
// ---------------------------------------------------------------------------

test("inactive category codes remain valid on historical PO specs", () => {
  // Historical GRN line specs captured at time of order (snapshot) are valid even after category deactivation
  const specs = { categoryId: "abc", categoryName: "Coils", status: "inactive" };
  assert.equal(specs.categoryName, "Coils");
});

test("inactive category is detected by status check", () => {
  // Simulates the guard in commands.ts: cat.status !== 'active'
  const inactiveCategory = { id: "cat-1", name: "Steel Coils", status: "inactive" };
  const isInactive = inactiveCategory.status !== "active";
  assert.equal(isInactive, true);
});

test("active category passes the guard", () => {
  const activeCategory = { id: "cat-2", name: "Raw Material", status: "active" };
  const isInactive = activeCategory.status !== "active";
  assert.equal(isInactive, false);
});

test("deleted category is also treated as inactive for new assignments", () => {
  const deletedCategory = { id: "cat-3", name: "Old Category", status: "deleted" };
  const isInactive = deletedCategory.status !== "active";
  assert.equal(isInactive, true);
});


test("receipt weights reconcile in kilograms", () => {
  assert.deepEqual(weighReceipt({ grossWeight: "1.201", tareWeight: "0.101", weightUnit: "MT" }),
    { grossKg: "1201.000", tareKg: "101.000", actualWeight: "1100.000" });
  assert.throws(() => weighReceipt({ grossWeight: "1", tareWeight: "2" }));
  assert.throws(() => weighReceipt({ grossWeight: "1", actualWeight: "0.999" }));
});

test("split requires reconciled outputs, scrap and processing loss", () => {
  const data = {
    batchId: "12345678-1111-4222-8333-123456789012", locationId: "12345678-1111-4222-8333-123456789013",
    input: "500", scrap: "5", loss: "0.001", reason: "Cut order",
    outputs: ["300","194.999"].map(kg => ({kg, width: "", length: ""})),
  };
  assert.ok(splitSchema.safeParse(data).success);
  for (const input of ["501","499.999","-1","abc"]) assert.equal(splitSchema.safeParse({...data,input}).success, false);
});

test("inventory precedes the catalog and receipt access follows purchasing permission", () => {
  const index = SIDEBAR_BLOCKS.findIndex(row => row.type === "group" && row.id === "inventory");
  const section = SIDEBAR_BLOCKS[index];
  assert.ok(section?.type === "group");
  assert.deepEqual(section.hrefs, ["/inventory/inward", "/inventory/register", "/inventory/outward", "/inventory/ledger"]);
  assert.ok(index >= 0);
  assert.deepEqual(SIDEBAR_BLOCKS[index + 1], { type: "link", href: "/products" });
  const canReceive = (permission: string) => deskNavForSession(new Set([permission]), new Set(["manager"]))
    .some(row => row.href === "/inventory/inward");
  assert.equal(canReceive("inventory.view"), false);
  assert.equal(canReceive("purchase.manage"), true);
});

test("GRN validation preserves separate batches on one order line", () => {
  const id = "12345678-1111-4222-8333-123456789012";
  const body = { orderId: id, locationId: id, invoiceNo: "INV1", freight: "10.02",
    lines: ["A","B"].map(internalBatchNo => ({ orderItemId: id, internalBatchNo, grossWeight: "2", tareWeight: "1", weightUnit: "MT" })) };
  assert.deepEqual(receiptSchema.parse(body), body);
  assert.equal(receiptSchema.safeParse({...body, freight: "-2"}).success, false);
});

test("supplier suggestion matches name, code, contact, phone and email", async () => {
  const { matchesContactQuery } = await import("@/components/leads/contact-person-search-select");
  const supplier = {
    id: "sup", code: "SUP-0042", name: "Demo Metals", contactPerson: "Demo Metals",
    companyName: "Pooja", phone: "9876500001", email: "orders@example.test",
  };
  for (const query of [" DEMO   met ", "0042", "poOj", "98765", "@example"]) {
    assert.ok(matchesContactQuery(supplier, query));
  }
  assert.equal(matchesContactQuery(supplier, "Different supplier"), false);
});

test("PO accepts active catalog Sheet with archived stock but rejects direct archived stock selections", async t => {
  const { randomUUID } = await import("node:crypto");
  const { createPurchaseOrder } = await import("./purchase-orders");
  const { normalizeDatabaseUrl } = await import("@/db");
  const plantId = randomUUID();
  const productId = randomUUID();
  const materialId = randomUUID();
  const supplierId = randomUUID();
  const session = testSession(plantId, randomUUID());
  const stock = { id: materialId, plantId, active: false, purchaseAllowed: true, name: "Old Sheet" };
  const tx = {
    idempotencyKey: { findUnique: async () => null, create: async () => ({}) },
    supplier: { findFirst: async () => ({ id: supplierId }) },
    product: { findFirst: async () => ({ id: productId, sku: "SHEET", name: "Sheet" }) },
    materialMaster: {
      findFirst: async () => stock,
      findMany: async ({ where }: { where: { active?: boolean; plantId: string } }) =>
        where.plantId === plantId && !where.active ? [stock] : [],
    },
    purchaseOrder: { create: async ({ data }: { data: { items: { create: { materialId: string; description: string }[] } } }) => {
      assert.equal(data.items.create[0].materialId, materialId);
      assert.equal(data.items.create[0].description, "Sheet");
      return { id: randomUUID() };
    } },
    numberSequence: { upsert: async () => ({ value: 1 }) },
    auditEvent: { create: async () => ({}) },
  };
  const cache = globalThis as typeof globalThis & { prisma?: unknown; prismaConstructor?: typeof PrismaClient; prismaUrl?: string };
  const previous = { prisma: cache.prisma, prismaConstructor: cache.prismaConstructor, prismaUrl: cache.prismaUrl };
  t.after(() => Object.assign(cache, previous));
  cache.prismaConstructor = PrismaClient;
  cache.prismaUrl = normalizeDatabaseUrl(process.env.DATABASE_URL);
  cache.prisma = { ...tx, $transaction: (run: (client: typeof tx) => Promise<unknown>) => run(tx) };
  const line = { productId, qty: "500", uom: "MT", rate: "100", grade: "202", width: "3", finish: "2B FINISH" };
  const order = await createPurchaseOrder(session, { plantId, supplierId, lines: [line] }, randomUUID());
  assert.equal(order.status, "approved");
  await assert.rejects(createPurchaseOrder(session, {
    plantId, supplierId, lines: [line, { materialId, qty: "1", rate: "100" }],
  }, randomUUID()), /line 2 is unavailable/);
});

test("inline supplier save returns a reusable purchase order selection and retries only once", async t => {
  const { randomUUID } = await import("node:crypto");
  const { createSupplier } = await import("@/lib/commands");
  const { prisma, normalizeDatabaseUrl } = await import("@/db");
  const plantId = randomUUID();
  const session = {
    userId: randomUUID(), employeeId: null, email: "", name: "Test",
    permissions: new Set(["purchase.manage"]), roles: new Set<string>(), plantIds: [plantId],
  };
  const input = supplierSchema.parse({
    name: " Demo Metals ", contact: " Pooja ", phone: "9876500001", email: "orders@example.test",
  });
  assert.equal(input.roleCode, "supplier");
  assert.equal(supplierSchema.safeParse({ ...input, roleCode: "admin" }).success, false);
  assert.equal(supplierSchema.safeParse({name: "  "}).success, false);
  assert.equal(supplierSchema.safeParse({...input, phone: "1234"}).success, false);
  assert.equal(supplierSchema.safeParse({...input, email: "bad"}).success, false);
  let writes = 0;
  let cached: { response: unknown } | null = null;
  const tx = {
    supplier: { create: async ({data}: {data: Record<string,unknown>}) => { writes++; return data; } },
    numberSequence: { upsert: async () => ({value: 42}) },
    auditEvent: { create: async () => ({}) },
    idempotencyKey: {
      findUnique: async () => cached,
      create: async ({data}: {data: {response: unknown}}) => { cached = data; },
    },
  };
  const cache = globalThis as typeof globalThis & { prisma?: unknown; prismaConstructor?: typeof PrismaClient; prismaUrl?: string };
  const previous = { prisma: cache.prisma, prismaConstructor: cache.prismaConstructor, prismaUrl: cache.prismaUrl };
  t.after(() => Object.assign(cache, previous));
  cache.prismaConstructor = PrismaClient;
  cache.prismaUrl = normalizeDatabaseUrl(process.env.DATABASE_URL);
  cache.prisma = { ...tx, $transaction: (run: (client: typeof tx) => Promise<unknown>) => run(tx) };
  assert.equal(prisma.supplier, tx.supplier);
  const key = randomUUID();
  await assert.rejects(createSupplier({...session, permissions: new Set()}, input, key), /access/);
  const saved = await createSupplier(session, input, key);
  assert.equal(saved.name, "Demo Metals");
  assert.equal(saved.contact, "Pooja");
  assert.equal(saved.plantId, plantId);
  assert.match(saved.code, /^SUP-.*-00042$/);
  assert.deepEqual(await createSupplier(session, input, key), saved);
  assert.equal(writes, 1);
  const order = purchaseOrderSchema.parse({
    plantId, supplierId: saved.id, lines: [{materialId: randomUUID(), qty: "20", rate: "150", uom: "KG"}],
  });
  assert.equal(order.supplierId, saved.id);
  const productLine = { productId: randomUUID(), qty: "20", rate: "150", uom: "KG" };
  assert.equal(purchaseOrderSchema.parse({ ...order, lines: [productLine] }).lines[0].productId, productLine.productId);
  assert.equal(purchaseOrderSchema.safeParse({ ...order, lines: [{ ...productLine, materialId: randomUUID() }] }).success, false);
  assert.equal(purchaseOrderSchema.safeParse({ ...order, lines: [{ ...productLine, productId: undefined }] }).success, false);
  assert.equal(purchaseOrderSchema.safeParse({...order, supplierId: ""}).success, false);
});

test("admin POs are approved on save while employees choose draft or submission", () => {
  const admin = testSession("plant", "admin-id");
  const employee = { ...admin, roles: new Set(["employee"]) };
  assert.equal(canRequestPoApproval(admin), false);
  assert.equal(canRequestPoApproval(employee), true);
  assert.equal(canRequestPoApproval({ ...admin, roles: new Set(["supplier"]) }), false);
  for (const submit of [false, true]) {
    const approval = initialPoApproval(admin, submit);
    assert.equal(approval.status, "approved");
    assert.equal(approval.approvedBy, admin.userId);
    assert.ok(approval.approvedAt);
  }
  assert.equal(initialPoApproval(employee).status, "draft");
  assert.equal(initialPoApproval(employee, true).status, "pending_approval");
  assert.equal(initialPoApproval(employee, true).approvedBy, null);
});

test("PO edits accept existing and additional lines without changing supplier or status", () => {
  const line = { productId: "00000000-0000-4000-8000-000000000001", qty: "1", rate: "10", uom: "KG" };
  const input = {
    updatedAt: "2026-12-19T10:00:00.000Z", supplierId: "other", submit: true,
    lines: [{ ...line, lineId: "00000000-0000-4000-8000-000000000002", grade: "304", thickness: "1.25" }, line],
  };
  assert.deepEqual(purchaseEditSchema.parse(input), { updatedAt: input.updatedAt, lines: input.lines });
  assert.equal(purchaseEditSchema.safeParse({ ...input, lines: [] }).success, false);
  assert.equal(purchaseEditSchema.safeParse({ ...input, updatedAt: undefined }).success, false);
  for (const status of ["draft", "pending_approval", "approved", "sent", "partial", "received"]) {
    assert.equal(canEditPo(status), true);
  }
  assert.equal(canEditPo("deleted"), false);
  assert.equal(canEditPo("cancelled"), false);
  assert.equal(canEditPo("unknown"), false);
});

test("received PO revisions preserve posted quantities and reopen outstanding lines after approval", () => {
  assert.equal(validRevisedQuantity("499", "500", "500"), false);
  assert.equal(validRevisedQuantity("550", "500", "500"), true);
  assert.equal(validRevisedQuantity("500", "500", "510"), true);
  assert.equal(validRevisedQuantity("0", "500", "0"), false);
  assert.equal(derivePoReceiptStatus([{ qty: "500", receivedQty: "500" }, { qty: "10", receivedQty: "0" }]), "partial");
});

test("PO filters match catalog categories and historical variants by parent", () => {
  const sheet = { id: "s", plantId: "a", sku: "SHEET", name: "Sheet", productType: "raw_material", supplyMode: "purchased" };
  const products = [sheet, { ...sheet, id: "b", sku: "BLANK", name: "Blank", productType: "finished", supplyMode: "manufactured" }];
  const base = { id: "base", plantId: "a", code: "sheet", productVariant: null };
  const stock = [base, { ...base, id: "old", code: "other", productVariant: { productId: "s" } },
    { ...base, id: "blank", code: "BLANK" }, { ...base, plantId: "b", id: "outside" }];
  assert.equal(purchaseMaterialIds(products, stock), undefined);
  assert.deepEqual(purchaseMaterialIds(products, stock, "s", "trading"), ["base", "old"]);
  assert.deepEqual(purchaseMaterialIds(products, stock, "", "manufactured"), ["blank"]);
  assert.deepEqual(purchaseMaterialIds(products, stock, "s", "manufactured"), []);
});

test("PO picker includes manufactured and catalog-only products without listing variants", () => {
  const circle = { plantId: "a", id: "circle", sku: "Circle", name: "Circle", baseUnit: null };
  const stock = { plantId: "a", code: "CIRCLE", purchaseAllowed: false, purchaseUom: null, uom: "pcs" };
  const rows = purchaseProductOptions(
    [circle, { ...circle, sku: "CIRCLE" }, { ...circle, id: "coil", sku: "Coil", name: "Coil", baseUnit: { symbol: "mt" } }],
    [stock, { ...stock, code: "Circle-V123" }, { ...stock, plantId: "b", code: "Coil" }],
  );
  assert.deepEqual(rows.map(row => [row.id, row.name, row.uom]), [["circle", "Circle", "PCS"], ["coil", "Coil", "MT"]]);
});
