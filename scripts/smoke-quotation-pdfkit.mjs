/**
 * Local smoke test for ESM PDFKit quotation rendering.
 * Run: npx tsx scripts/smoke-quotation-pdfkit.mjs
 */
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const { buildQuotationPdfBuffer } = await import(
  pathToFileURL(path.join(root, "src/modules/leads/quotations/quotation-pdfkit.ts")).href
);

function money(n) {
  return { toString: () => Number(n).toFixed(2) };
}

function makeItem(overrides = {}) {
  return {
    description: "SS Pipe 304 Seamless",
    grade: "304",
    size: '2"',
    qty: money(100),
    uom: "PCS",
    rate: money(450),
    amount: money(45000),
    weightKg: money(120),
    gstPercent: money(18),
    pricingBasis: "PER_PIECE",
    expectedDeliveryDate: new Date("2026-04-20"),
    product: null,
    leadItem: null,
    ...overrides,
  };
}

function makeQuote({ items, notes }) {
  const subtotal = items.reduce((s, it) => s + Number(it.amount.toString()), 0);
  const freight = 1500;
  const packing = 500;
  const loading = 300;
  const gstAmount = subtotal * 0.18;
  const total = subtotal + freight + packing + loading + gstAmount;
  return {
    id: "smoke-quote",
    quotationNumber: "QT-SMOKE-001",
    version: 1,
    status: "DRAFT",
    createdAt: new Date("2026-03-01T10:00:00+05:30"),
    validUntil: new Date("2026-03-15T18:00:00+05:30"),
    sentAt: null,
    sentVia: null,
    plantId: "plant-smoke",
    notes: notes ?? null,
    subtotal: money(subtotal),
    freightAmount: money(freight),
    packingCharges: money(packing),
    loadingCharges: money(loading),
    gstPercent: money(18),
    total: money(total),
    taxBreakup: { gstAmount: gstAmount.toFixed(2) },
    createdBy: { id: "u1", name: "Smoke CRM", phone: "9999999999" },
    items,
    lead: {
      companyName: "Acme Fabricators Pvt Ltd",
      customerName: "Ravi Kumar",
      phone: "9876543210",
      email: "buyer@acme.example",
      gstin: "09AAAAA0000A1Z5",
      address:
        "Plot 12, Industrial Area Phase II, Near Ring Road Bypass, Moradabad, Uttar Pradesh 244001",
      advancePayment: money(10000),
    },
  };
}

const outDir = path.join(root, ".tmp", "pdf-smoke");
mkdirSync(outDir, { recursive: true });

const party = { name: "Desk User", phone: "9410480440" };
const opts = { crm: party, plantHead: { name: "Plant Head", phone: "9410480441" } };

const cases = [
  {
    name: "single-item",
    quote: makeQuote({
      items: [
        makeItem({
          description: "Circle",
          grade: "304",
          size: "8 inch",
          qty: money(1050),
          uom: "PCS",
          weightKg: money(241.92),
          rate: money(280),
          amount: money(67737.6),
          pricingBasis: "PER_KG",
          expectedDeliveryDate: new Date("2026-12-20T00:00:00+05:30"),
        }),
      ],
    }),
  },
  {
    name: "multi-item",
    quote: makeQuote({
      items: [
        makeItem({
          description: "Circle",
          grade: "304",
          size: "8 inch",
          qty: money(1050),
          uom: "PCS",
          weightKg: money(241.92),
          rate: money(280),
          amount: money(67737.6),
          pricingBasis: "PER_KG",
          expectedDeliveryDate: new Date("2026-12-20T00:00:00+05:30"),
        }),
        makeItem({
          description: "Coil",
          grade: "310",
          size: "4 mm",
          qty: money(100),
          uom: "KG",
          weightKg: money(100),
          rate: money(100),
          amount: money(10000),
          pricingBasis: "PER_KG",
          expectedDeliveryDate: new Date("2026-12-15T00:00:00+05:30"),
        }),
        makeItem({
          description: "Rod",
          grade: "304",
          size: "12 mm",
          qty: money(50),
          uom: "PCS",
          weightKg: money(80),
          rate: money(220),
          amount: money(17600),
          pricingBasis: "PER_KG",
          expectedDeliveryDate: new Date("2026-12-22T00:00:00+05:30"),
        }),
      ],
    }),
  },
  {
    name: "multi-page-long-terms",
    quote: makeQuote({
      items: Array.from({ length: 18 }, (_, i) =>
        makeItem({
          description: `Line item ${i + 1} — SS fabricated component with extended material notes and finish details`,
          grade: i % 2 === 0 ? "304" : "316",
          size: `${20 + i}mm`,
          qty: money(10 + i),
          amount: money(5000 + i * 750),
          rate: money(400 + i * 10),
        }),
      ),
      notes:
        "Customer requested staggered delivery across three weeks. Confirm packing list against this quotation before dispatch. " +
        "Any site-cut deviations must be approved in writing. Retention of advance against final invoice as agreed. " +
        "Additional special instructions: inspect weld finish, verify heat numbers on mill TCs, and hold consignment until buyer QC clearance.",
    }),
  },
];

const logoPath = path.join(root, "public", "brand", "ss-badge-blue.png");
console.log("logo:", existsSync(logoPath) ? logoPath : "(fallback drawing)");

for (const c of cases) {
  const pdf = await buildQuotationPdfBuffer(c.quote, opts);
  const out = path.join(outDir, `${c.name}.pdf`);
  writeFileSync(out, pdf);
  const ok = pdf.length > 500 && pdf.subarray(0, 5).toString() === "%PDF-";
  console.log(`${c.name}: ${ok ? "OK" : "FAIL"} bytes=${pdf.length} -> ${out}`);
  if (!ok) process.exitCode = 1;
}

const PDFDocument = (await import("pdfkit")).default;
const probe = new PDFDocument({ size: "A4" });
if (typeof probe.text !== "function") {
  console.error("pdfkit ESM default export unexpected");
  process.exitCode = 1;
} else {
  console.log("pdfkit ESM default export: OK");
}

console.log("smoke complete");
