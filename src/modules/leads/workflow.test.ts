import { PrismaClient } from "@prisma/client";
import assert from "node:assert/strict";
import test from "node:test";
import { leadConvertSchema, leadCreateSchema, leadDraftUpsertSchema, leadStatusChangeSchema, leadVerifySchema } from "@/lib/schemas";
import {
  canTransitionLead,
  leadCanConvert,
  leadCanVerify,
  leadRequiresLostReason,
  leadStatusLabel,
  manualLeadStatusOptions,
} from "@/modules/leads/status";

test("lead creation and draft autosave preserve the optional alternate phone", () => {
  const lead = {
    customerName: "Sample Buyer",
    phone: "9123456789",
    source: "PHONE",
    items: [{ quantity: "1", itemDescription: "Sheet", uom: "KG" }],
  };
  const alternatePhone = "9234567890";
  const parsed = leadCreateSchema.parse({ ...lead, alternatePhone });
  assert.equal(parsed.phone, lead.phone);
  assert.equal(parsed.alternatePhone, alternatePhone);
  assert.equal(leadCreateSchema.parse(lead).alternatePhone, undefined);
  assert.equal(leadCreateSchema.safeParse({ ...lead, alternatePhone: "" }).success, true);
  assert.equal(leadCreateSchema.safeParse({ ...lead, alternatePhone: "92345" }).success, false);

  for (const value of ["92345", alternatePhone, ""]) {
    const draft = leadDraftUpsertSchema.parse({ formSnapshot: {}, alternatePhone: value });
    assert.equal(draft.alternatePhone, value);
  }
});

test("verification requires quantity & UOM confirmation and keeps notes optional", () => {
  const checks = { quantityConfirmed: true } as const;
  assert.equal(leadVerifySchema.safeParse({ checks }).success, true);
  assert.equal(leadVerifySchema.safeParse({ checks: { quantityConfirmed: false } }).success, false);
  assert.equal(leadVerifySchema.safeParse({ checks: {} }).success, false);
});

test("verification is available before qualified or terminal states", () => {
  assert.equal(leadCanVerify("NEW"), true);
  assert.equal(leadCanVerify("ON_HOLD"), true);
  assert.equal(leadCanVerify("VERIFICATION_PENDING"), true);
  assert.equal(leadCanVerify("VERIFIED"), false);
  assert.equal(leadCanVerify("REJECTED"), false);
  assert.equal(canTransitionLead("NEW", "VERIFIED"), false);
  assert.equal(canTransitionLead("REJECTED", "VERIFIED"), false);
});

test("conversion is allowed from qualified, quote, negotiation, and sample approval", () => {
  const leadItemId = "d2719c81-5a66-45c6-a215-6c4131fb6c5d";
  const productId = "58b4ef2a-06bb-4470-92e1-f30a1c48c792";
  const quotationId = "a1b2c3d4-e5f6-4789-a012-3456789abcde";
  assert.equal(leadCanConvert("VERIFIED"), true);
  assert.equal(leadCanConvert("QUOTATION_SENT"), true);
  assert.equal(leadCanConvert("NEGOTIATION"), true);
  assert.equal(leadCanConvert("SAMPLE_APPROVAL"), true);
  assert.equal(leadCanConvert("REJECTED"), false);
  assert.equal(
    leadConvertSchema.safeParse({ quotationId, lines: [{ leadItemId, productId }] }).success,
    true,
  );
  assert.equal(leadConvertSchema.safeParse({ lines: [{ leadItemId, productId }] }).success, false);
  assert.equal(leadConvertSchema.safeParse({ lines: [] }).success, false);
  assert.equal(
    leadConvertSchema.safeParse({ quotationId, lines: [{ leadItemId: "bad-id" }] }).success,
    false,
  );
});

test("rejection and loss transitions require a reason", () => {
  assert.equal(leadRequiresLostReason("REJECTED"), true);
  assert.equal(leadRequiresLostReason("LOST"), true);
  assert.equal(leadRequiresLostReason("VERIFIED"), false);
});

test("lost and rejected status changes require structured codes", () => {
  assert.equal(leadStatusChangeSchema.safeParse({ status: "LOST" }).success, false);
  assert.equal(
    leadStatusChangeSchema.safeParse({ status: "LOST", lostReasonCode: "PRICE_HIGH" }).success,
    true,
  );
  assert.equal(
    leadStatusChangeSchema.safeParse({ status: "LOST", lostReasonCode: "OTHER" }).success,
    false,
  );
  assert.equal(
    leadStatusChangeSchema.safeParse({
      status: "LOST",
      lostReasonCode: "OTHER",
      lostReasonNote: "Customer chose local vendor",
    }).success,
    true,
  );
  assert.equal(
    leadStatusChangeSchema.safeParse({ status: "REJECTED", lostReasonCode: "BELOW_MOQ" }).success,
    true,
  );
  assert.equal(
    leadStatusChangeSchema.safeParse({ status: "REJECTED", lostReasonCode: "PRICE_HIGH" }).success,
    false,
  );
});

test("manual stage options follow pipeline order and deprecate verification pending", () => {
  assert.equal(leadStatusLabel("VERIFIED"), "Qualified");
  assert.equal(leadStatusLabel("VERIFICATION_PENDING"), "Ready for verification (legacy)");
  assert.deepEqual(manualLeadStatusOptions("NEW"), [
    "CONTACTED",
    "FOLLOW_UP",
    "ON_HOLD",
    "LOST",
    "REJECTED",
  ]);
  assert.ok(!manualLeadStatusOptions("CONTACTED").includes("VERIFIED"));
  assert.ok(!manualLeadStatusOptions("CONTACTED").includes("CONVERTED"));
  assert.ok(!manualLeadStatusOptions("CONTACTED").includes("VERIFICATION_PENDING"));
  assert.ok(manualLeadStatusOptions("CONTACTED").includes("QUOTATION_SENT"));
  assert.ok(manualLeadStatusOptions("QUOTATION_SENT").includes("NEGOTIATION"));
});

test("sample approval transitions require custom order type", () => {
  assert.equal(canTransitionLead("QUOTATION_SENT", "SAMPLE_APPROVAL", { orderType: "READY_STOCK" }), false);
  assert.equal(canTransitionLead("QUOTATION_SENT", "SAMPLE_APPROVAL", { orderType: "CUSTOM" }), true);
  assert.equal(canTransitionLead("NEGOTIATION", "SAMPLE_APPROVAL", { orderType: "CUSTOM" }), true);
  assert.ok(manualLeadStatusOptions("QUOTATION_SENT", "STANDARD").includes("NEGOTIATION"));
  assert.ok(!manualLeadStatusOptions("QUOTATION_SENT", "READY_STOCK").includes("SAMPLE_APPROVAL"));
  assert.ok(manualLeadStatusOptions("QUOTATION_SENT", "CUSTOM").includes("SAMPLE_APPROVAL"));
});

test("negotiation can return to quotation sent or move toward conversion", () => {
  assert.equal(canTransitionLead("NEGOTIATION", "QUOTATION_SENT"), true);
  assert.equal(canTransitionLead("QUOTATION_SENT", "NEGOTIATION"), true);
});

test("lead dropdown and save support same-name legacy and simple products, with or without a matching rate", async t => {
  const { randomUUID } = await import("node:crypto");
  const { leadProductCatalog } = await import("./queries");
  const { createLeadManual } = await import("./commands");
  const { prisma, normalizeDatabaseUrl } = await import("@/db");
  const { resolveProductFieldConfig } = await import("@/lib/domain/product-spec-fields");
  const plantId = randomUUID();
  const category = { id: randomUUID(), plantId, name: "Trading Products", code: "TRADING", parentId: null };
  const unit = { id: randomUUID(), symbol: "KG", name: "Kilogram", isActive: true, unitType: "weight" };
  const simple = { id: randomUUID(), name: "Coil", sku: "PRD-2026-00001", plantId, category, categoryId: category.id, variants: [] };
  const legacy = { ...simple, id: randomUUID(), sku: "SSM-TRD-COIL" };
  const stock = { id: randomUUID(), code: simple.sku };
  const oldStock = { id: randomUUID(), sellingPrice: "150", uom: "KG" };
  const option = {
    id: randomUUID(), sku: "COIL-304", productId: legacy.id, product: legacy,
    grade: "304", finish: "2B", thicknessMm: "1", widthMm: "1250",
    materialMaster: oldStock, materialMasterId: oldStock.id, attributes: {},
  };
  const catalogRows = [{ ...legacy, variants: [option] }, simple];
  const saved: Array<Record<string, unknown>> = [];
  const create = async () => ({});
  const tx = {
    productCategory: { findMany: async () => [category] },
    product: { findMany: async () => catalogRows, findFirst: async () => simple },
    materialMaster: { findMany: async () => [stock] },
    productVariant: { findMany: async () => [option] },
    productUom: { findMany: async () => [{ unit, isDefault: true }] },
    customer: { findFirst: async () => ({ id: randomUUID() }), update: create },
    lead: { create }, leadActivity: { create }, leadStatusHistory: { create }, auditEvent: { create },
    leadItem: { create: async ({ data }: { data: Record<string, unknown> }) => saved.push(data) },
    idempotencyKey: { findUnique: async () => null, create },
    numberSequence: { upsert: async () => ({ value: 1 }) },
  };
  const cache = globalThis as typeof globalThis & { prisma?: unknown; prismaConstructor?: typeof PrismaClient; prismaUrl?: string };
  const previous = { prisma: cache.prisma, prismaConstructor: cache.prismaConstructor, prismaUrl: cache.prismaUrl };
  t.after(() => Object.assign(cache, previous));
  cache.prismaConstructor = PrismaClient;
  cache.prismaUrl = normalizeDatabaseUrl(process.env.DATABASE_URL);
  cache.prisma = { ...tx, $transaction: (run: (client: typeof tx) => Promise<unknown>) => run(tx) };
  assert.equal(prisma.leadItem, tx.leadItem);
  const catalog = await leadProductCatalog([plantId]);
  assert.deepEqual(catalog.products.map(row => row.id), [legacy.id, simple.id]);
  assert.equal(resolveProductFieldConfig({ ...simple, name: "SS Coil" })?.id, "coil");
  const specifications = { grade: "304", finish: "2B", thickness: "1", width: "1250" };
  const line = { parentProductId: simple.id, quantity: "100", uom: "KG", specifications };
  const input = leadCreateSchema.parse({
    customerName: "Test", customerId: randomUUID(), source: "PHONE",
    items: [
      { ...line, priceOffered: "180" },
      { ...line, parentProductId: legacy.id, productId: oldStock.id, productVariantId: option.id, priceOffered: "150" },
      { ...line, parentProductId: legacy.id, specifications: { ...specifications, width: "1350" } },
    ],
  });
  await createLeadManual({
    userId: randomUUID(), employeeId: null, email: "", name: "Tester",
    roles: new Set(), permissions: new Set(["lead.manage"]), plantIds: [plantId],
  }, input, randomUUID());
  assert.equal(saved.length, 3);
  assert.equal(saved[0].productId, stock.id);
  assert.equal(saved[0].productVariantId, null);
  assert.equal(saved[0].unitId, unit.id);
  assert.equal(String(saved[0].priceOffered), "180");
  assert.equal(saved[1].productId, oldStock.id);
  assert.equal(saved[1].productVariantId, option.id);
  assert.equal(saved[2].parentProductId, legacy.id);
  assert.equal(saved[2].productVariantId, null);
  assert.deepEqual(saved[2].specifications, { ...specifications, width: "1350", ratePending: true });
});
