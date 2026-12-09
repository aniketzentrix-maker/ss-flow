import { readFileSync } from "node:fs";
import path from "node:path";
import type { quotationDetail } from "@/modules/leads/quotations/queries";
import { quotationLinePresentation } from "@/modules/leads/quotations/line-description";
import { formatDate as formatDateIst, formatDateTime as formatDateTimeIst } from "@/lib/format";
import { formatUomLabel, normalizeUom } from "@/lib/domain/uom";
import { SS_METALS_LETTERHEAD } from "@/modules/leads/quotations/company-letterhead";
import {
  resolveCrmParty,
  resolveCrmPartyForUserId,
  resolvePlantHeadParty,
  type QuotationParty,
} from "@/modules/leads/quotations/document-parties";

type Quote = NonNullable<Awaited<ReturnType<typeof quotationDetail>>>;

export type QuotationRenderOptions = {
  archived?: boolean;
  sentAt?: Date;
  sentVia?: string | null;
  /** Prefer the logged-in desk user for the CRM line on customer PDFs. */
  crmUserId?: string;
  crm?: QuotationParty | null;
  plantHead?: QuotationParty | null;
};

/** Standard T&Cs shown on every SS METALS quotation / estimate PDF. */
export const STANDARD_QUOTATION_TERMS = [
  "Actual delivery may be delayed by 2–3 working days.",
  "The delivered quantity may vary by 5–10 pieces (less or more) from the ordered quantity.",
  "Please carefully verify the size, rate, and other details before confirming the order. The firm shall not be responsible for any discrepancies or claims raised thereafter.",
  "Presenting the original order/quotation copy at the time of delivery is mandatory. Otherwise, the advance amount will not be adjusted.",
] as const;

const NAVY = "#0b2a4a";
const NAVY_SOFT = "#1e3a5f";
const BORDER = "#9eb6d1";
const MIN_LINE_ROWS = 5;

export function quotationDocumentFilename(quotationNumber: string, version: number) {
  const safe = quotationNumber.replace(/[^\w-]+/g, "-");
  return `${safe}-v${version}.html`;
}

function formatDate(value: Date | string) {
  return formatDateIst(value);
}

function formatDateTime(value: Date | string) {
  return formatDateTimeIst(value);
}

function formatInr(value: string | { toString(): string }) {
  const n = Number(value.toString());
  if (!Number.isFinite(n)) return escapeHtml(value.toString());
  return escapeHtml(
    n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  );
}

function brandDataUri(filename: string) {
  try {
    const filePath = path.join(process.cwd(), "public", "brand", filename);
    const buf = readFileSync(filePath);
    return `data:image/png;base64,${buf.toString("base64")}`;
  } catch {
    return "";
  }
}

function partyLine(party: QuotationParty | null | undefined) {
  if (!party?.name) return "—";
  const phone = party.phone?.trim();
  if (!phone) return escapeHtml(party.name);
  return `<div class="party-name">${escapeHtml(party.name)}</div><div class="party-phone">${escapeHtml(phone)}</div>`;
}

/** Resolve CRM + Plant Head, then render the shared quotation HTML document. */
export async function buildQuotationDocumentHtml(quote: Quote, options?: QuotationRenderOptions) {
  const crm =
    options?.crm ??
    (options?.crmUserId ? await resolveCrmPartyForUserId(options.crmUserId) : null) ??
    resolveCrmParty(quote.createdBy);
  const plantHead =
    options?.plantHead !== undefined
      ? options.plantHead
      : await resolvePlantHeadParty(quote.plantId);
  return renderQuotationHtml(quote, { ...options, crm, plantHead });
}

export function renderQuotationHtml(quote: Quote, options?: QuotationRenderOptions) {
  const customerName = quote.lead.companyName || quote.lead.customerName || "Customer";
  const quoteDate = formatDate(quote.createdAt);
  const validUntil = formatDateTime(quote.validUntil);
  const logoUri = brandDataUri(SS_METALS_LETTERHEAD.logoFile);
  const crm = options?.crm ?? resolveCrmParty(quote.createdBy);
  const plantHead = options?.plantHead ?? null;

  const itemRows = quote.items.map((item, index) => {
    const line = quotationLinePresentation({
      description: item.description,
      grade: item.grade,
      size: item.size,
      product: item.product,
      leadItem: item.leadItem,
    });
    const deliveryBy =
      item.expectedDeliveryDate ?? item.leadItem?.expectedDeliveryDate ?? null;
    const deliveryLabel = deliveryBy ? formatDate(deliveryBy) : "—";
    const gstPct = normalizeGstPercentLabel(item.gstPercent ?? quote.gstPercent);
    const amountInclusive = amountInclusiveOfGst(item.amount, gstPct);
    const leadEstimatedWeight =
      item.leadItem &&
      "estimatedWeight" in item.leadItem &&
      item.leadItem.estimatedWeight != null
        ? String(item.leadItem.estimatedWeight)
        : "";
    const weightRaw =
      item.weightKg != null && Number(item.weightKg.toString()) > 0
        ? item.weightKg.toString()
        : leadEstimatedWeight && Number(leadEstimatedWeight) > 0
          ? leadEstimatedWeight
          : "";
    const weightLabel = weightRaw ? `${escapeHtml(weightRaw)} kg` : "—";
    const pricingBasis = String(
      item.pricingBasis ??
        (item.leadItem && "pricingBasis" in item.leadItem
          ? item.leadItem.pricingBasis
          : "") ??
        "",
    )
      .trim()
      .toUpperCase();
    const offerUnit =
      pricingBasis === "PER_KG"
        ? "kg"
        : pricingBasis === "PER_PIECE" || pricingBasis === "PER_PCS"
          ? "pcs"
          : normalizeUom(item.uom) === "PCS"
            ? "pcs"
            : normalizeUom(item.uom) === "KG" || normalizeUom(item.uom) === "MT"
              ? "kg"
              : "kg";
    const offerLabel = `${formatInr(item.rate)}/${escapeHtml(offerUnit)}`;
    return `
    <tr>
      <td class="col-sno">${index + 1}</td>
      <td class="col-desc">
        <div class="line-title">${escapeHtml(line.title)}</div>
      </td>
      <td class="col-grade">${escapeHtml(line.grade)}</td>
      <td class="col-size">${escapeHtml(line.size)}</td>
      <td class="col-qty num">${escapeHtml(item.qty.toString())} ${escapeHtml(formatUomLabel(item.uom))}</td>
      <td class="col-weight num">${weightLabel}</td>
      <td class="col-rate num">${offerLabel}</td>
      <td class="col-vog num">${formatInr(item.amount)}</td>
      <td class="col-gst num">${escapeHtml(gstPct)}%</td>
      <td class="col-amt num">${formatInr(amountInclusive)}</td>
      <td class="col-delivery">${escapeHtml(deliveryLabel)}</td>
    </tr>`;
  });

  while (itemRows.length < MIN_LINE_ROWS) {
    const n = itemRows.length + 1;
    itemRows.push(`
    <tr class="empty-row">
      <td class="col-sno">${n}</td>
      <td class="col-desc">&nbsp;</td>
      <td class="col-grade">&nbsp;</td>
      <td class="col-size">&nbsp;</td>
      <td class="col-qty">&nbsp;</td>
      <td class="col-weight">&nbsp;</td>
      <td class="col-rate">&nbsp;</td>
      <td class="col-vog">&nbsp;</td>
      <td class="col-gst">&nbsp;</td>
      <td class="col-amt">&nbsp;</td>
      <td class="col-delivery">&nbsp;</td>
    </tr>`);
  }

  const tax = quote.taxBreakup as {
    gstAmount?: string;
    taxableAmount?: string;
  } | null;
  const gstAmount = tax?.gstAmount ?? null;
  const gstValue =
    gstAmount != null && gstAmount !== ""
      ? `₹ ${formatInr(gstAmount)}`
      : "—";

  const advanceRaw = quote.lead.advancePayment?.toString() ?? "0";
  const advanceAmount = Number(advanceRaw);
  const hasAdvance = Number.isFinite(advanceAmount) && advanceAmount > 0;
  const totalEstimate = Number(quote.total);
  const finalAfterAdvance =
    hasAdvance && Number.isFinite(totalEstimate)
      ? Math.max(0, totalEstimate - advanceAmount)
      : null;
  const advanceAndFinalRows = hasAdvance
    ? `<tr><td class="label">Advance Amount</td><td class="num">₹ ${formatInr(advanceRaw)}</td></tr>
          <tr class="grand final"><td>Final Amount</td><td class="num">₹ ${formatInr(
            finalAfterAdvance!.toFixed(2),
          )}</td></tr>`
    : "";

  const termsBlock = STANDARD_QUOTATION_TERMS.map((term) => `<li>${escapeHtml(term)}</li>`).join(
    "",
  );
  const phones = SS_METALS_LETTERHEAD.phones.join(", ");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(quote.quotationNumber)} v${quote.version}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: "Segoe UI", "Helvetica Neue", Arial, sans-serif;
      color: #152033;
      margin: 0;
      padding: 18px 22px 28px;
      font-size: 11.5px;
      line-height: 1.45;
      background: #fff;
    }
    .doc { max-width: 920px; margin: 0 auto; }
    .letterhead {
      display: grid;
      grid-template-columns: 84px 1fr auto;
      gap: 14px;
      align-items: start;
      padding-bottom: 12px;
      border-bottom: 3px solid ${NAVY};
      margin-bottom: 14px;
    }
    .logo {
      width: 72px;
      height: 72px;
      object-fit: contain;
      border-radius: 16px;
    }
    .logo-fallback {
      width: 72px;
      height: 72px;
      border-radius: 16px;
      background: ${NAVY};
      color: #d4a017;
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 800;
      font-size: 22px;
      letter-spacing: -0.04em;
    }
    .brand-center { text-align: center; padding-top: 2px; }
    .doc-kicker {
      margin: 0;
      font-size: 13px;
      font-weight: 700;
      color: ${NAVY};
      text-decoration: underline;
      text-underline-offset: 3px;
    }
    .brand-name {
      margin: 4px 0 2px;
      font-size: 28px;
      font-weight: 800;
      letter-spacing: 0.04em;
      color: ${NAVY};
      line-height: 1.1;
    }
    .brand-address {
      margin: 0;
      font-size: 11px;
      font-weight: 600;
      color: #243447;
      text-transform: uppercase;
      letter-spacing: 0.02em;
    }
    .brand-contact {
      margin: 4px 0 0;
      font-size: 10.5px;
      color: #3b4b5f;
    }
    .quote-meta-right {
      text-align: right;
      min-width: 150px;
    }
    .msme-badge {
      display: inline-block;
      border: 1.5px solid ${NAVY};
      border-radius: 6px;
      padding: 6px 8px;
      color: ${NAVY};
      margin-bottom: 8px;
    }
    .msme-badge .msme-title {
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.08em;
      margin: 0;
    }
    .msme-badge .msme-sub {
      margin: 2px 0 0;
      font-size: 7.5px;
      font-weight: 700;
      letter-spacing: 0.04em;
      max-width: 120px;
      line-height: 1.25;
    }
    .doc-number {
      margin: 0;
      font-size: 11px;
      font-weight: 700;
      color: ${NAVY_SOFT};
    }
    .doc-version {
      margin: 2px 0 0;
      font-size: 10px;
      color: #5b6b7c;
    }
    .cards {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin-bottom: 14px;
    }
    .card {
      border: 1.5px solid ${BORDER};
      border-radius: 10px;
      overflow: hidden;
      background: #fff;
    }
    .card-head {
      background: ${NAVY};
      color: #fff;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      padding: 8px 12px;
    }
    .card-body { padding: 10px 12px 12px; }
    .kv { width: 100%; border-collapse: collapse; }
    .kv td { padding: 3px 0; vertical-align: top; font-size: 11.5px; }
    .kv td:first-child {
      width: 118px;
      color: #4b5c70;
      font-weight: 600;
      padding-right: 8px;
      white-space: nowrap;
    }
    .kv .valid-label {
      font-weight: 800;
      color: ${NAVY};
      text-transform: uppercase;
    }
    .kv .valid-value {
      font-weight: 800;
      color: ${NAVY};
    }
    .party-name {
      display: block;
      line-height: 1.35;
    }
    .party-phone {
      display: block;
      margin-top: 2px;
      color: #4b5c70;
      font-weight: 500;
      font-size: 10.5px;
      line-height: 1.3;
      white-space: nowrap;
    }
    .lines {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      margin-bottom: 14px;
    }
    .lines th {
      background: ${NAVY};
      color: #fff;
      font-weight: 700;
      font-size: 9.5px;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      padding: 8px 6px;
      border: 1px solid ${NAVY};
    }
    .lines td {
      border: 1px solid ${BORDER};
      padding: 7px 6px;
      vertical-align: top;
      font-size: 11px;
    }
    .lines tr.empty-row td { height: 28px; }
    .col-sno { width: 24px; text-align: center; }
    .col-desc { width: auto; }
    .col-grade, .col-size { width: 44px; }
    .col-weight { width: 56px; }
    .col-delivery {
      width: 64px;
      white-space: normal;
      line-height: 1.2;
      text-align: center;
    }
    .col-qty { width: 58px; }
    .col-rate { width: 64px; }
    .col-vog { width: 72px; }
    .col-gst { width: 40px; text-align: center; }
    .col-amt { width: 80px; }
    .th-split {
      display: block;
      line-height: 1.15;
      white-space: normal;
    }
    .line-title { font-weight: 700; color: #122033; }
    .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .bottom {
      display: grid;
      grid-template-columns: 1.35fr 0.9fr;
      gap: 12px;
      align-items: start;
      margin-bottom: 18px;
    }
    .terms {
      border: 1.5px solid ${BORDER};
      border-radius: 10px;
      overflow: hidden;
    }
    .terms-head {
      background: ${NAVY};
      color: #fff;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      padding: 8px 12px;
    }
    .terms-body { padding: 10px 12px 12px; }
    .terms ol {
      margin: 0;
      padding-left: 18px;
      color: #2a3a4d;
      font-size: 10.5px;
      line-height: 1.45;
    }
    .terms li {
      margin-bottom: 7px;
      overflow-wrap: anywhere;
      word-break: break-word;
    }
    .terms li:last-child { margin-bottom: 0; }
    .notes {
      margin: 10px 0 0;
      font-size: 10.5px;
      color: #3b4b5f;
    }
    .totals {
      border: 1.5px solid ${BORDER};
      border-radius: 10px;
      overflow: hidden;
    }
    .totals table { width: 100%; border-collapse: collapse; }
    .totals td {
      padding: 8px 12px;
      border-bottom: 1px solid #d7e2ef;
      font-size: 11.5px;
    }
    .totals tr:last-child td { border-bottom: none; }
    .totals .label { color: #3b4b5f; }
    .totals .grand td {
      background: ${NAVY};
      color: #fff;
      font-weight: 800;
      font-size: 12.5px;
    }
    .totals .grand.final td {
      background: ${NAVY_SOFT};
    }
    .signatures {
      display: grid;
      grid-template-columns: 1fr 1fr 1fr;
      gap: 28px;
      margin-top: 34px;
      padding-top: 8px;
    }
    .sig-block { text-align: center; }
    .sig-line {
      border-top: 1.5px solid #7f90a3;
      margin-top: 52px;
      padding-top: 8px;
      font-size: 11px;
      font-weight: 700;
      color: ${NAVY_SOFT};
    }
    .footnote {
      margin-top: 18px;
      font-size: 9.5px;
      color: #667085;
      text-align: center;
    }
    @media print {
      body { padding: 8px 10px; }
      .card, .terms, .totals { break-inside: avoid; }
      .signatures { break-inside: avoid; }
    }
  </style>
</head>
<body>
  <div class="doc">
    <header class="letterhead">
      <div>
        ${
          logoUri
            ? `<img class="logo" src="${logoUri}" alt="SS METALS" />`
            : `<div class="logo-fallback">SS</div>`
        }
      </div>
      <div class="brand-center">
        <p class="doc-kicker">${escapeHtml(SS_METALS_LETTERHEAD.documentTitle)}</p>
        <h1 class="brand-name">${escapeHtml(SS_METALS_LETTERHEAD.companyName)}</h1>
        <p class="brand-address">${escapeHtml(SS_METALS_LETTERHEAD.addressLine)}</p>
        <p class="brand-contact">Tel. ${escapeHtml(phones)}</p>
        <p class="brand-contact">${escapeHtml(SS_METALS_LETTERHEAD.email)}</p>
      </div>
      <div class="quote-meta-right">
        <div class="msme-badge">
          <p class="msme-title">${escapeHtml(SS_METALS_LETTERHEAD.msmeLabel)}</p>
          <p class="msme-sub">${escapeHtml(SS_METALS_LETTERHEAD.msmeSubtitle)}</p>
        </div>
        <p class="doc-number">${escapeHtml(quote.quotationNumber)}</p>
        <p class="doc-version">Version ${quote.version}</p>
      </div>
    </header>

    <section class="cards">
      <div class="card">
        <div class="card-head">Ship To</div>
        <div class="card-body">
          <table class="kv">
            <tr><td>Customer Name</td><td><strong>${escapeHtml(customerName)}</strong></td></tr>
            <tr><td>Phone</td><td>${quote.lead.phone ? escapeHtml(quote.lead.phone) : "—"}</td></tr>
            <tr><td>Email</td><td>${quote.lead.email ? escapeHtml(quote.lead.email) : "—"}</td></tr>
            <tr><td>GST No</td><td>${quote.lead.gstin ? escapeHtml(quote.lead.gstin) : "N/A"}</td></tr>
            <tr><td>Address</td><td>${quote.lead.address ? escapeHtml(quote.lead.address) : "—"}</td></tr>
          </table>
        </div>
      </div>
      <div class="card">
        <div class="card-head">Quotation Details</div>
        <div class="card-body">
          <table class="kv">
            <tr><td>CRM</td><td>${partyLine(crm)}</td></tr>
            <tr><td>Plant Head</td><td>${partyLine(plantHead)}</td></tr>
            <tr><td>Date</td><td>${quoteDate}</td></tr>
            <tr>
              <td class="valid-label">Valid Until</td>
              <td class="valid-value">${validUntil}</td>
            </tr>
          </table>
        </div>
      </div>
    </section>

    <table class="lines">
      <thead>
        <tr>
          <th class="col-sno">#</th>
          <th class="col-desc">Material / Description</th>
          <th class="col-grade">Grade</th>
          <th class="col-size">Size</th>
          <th class="col-qty">Qty</th>
          <th class="col-weight">Weight</th>
          <th class="col-rate">Offer (₹)</th>
          <th class="col-vog"><span class="th-split">Value of<br>Goods</span></th>
          <th class="col-gst">GST</th>
          <th class="col-amt"><span class="th-split">Amount,<br>inclusive of gst</span></th>
          <th class="col-delivery"><span class="th-split">Expected<br>Delivery</span></th>
        </tr>
      </thead>
      <tbody>${itemRows.join("")}</tbody>
    </table>

    <div class="bottom">
      <div class="terms">
        <div class="terms-head">Terms &amp; Conditions</div>
        <div class="terms-body">
          <ol>${termsBlock}</ol>
          ${
            quote.notes
              ? `<p class="notes"><strong>Notes:</strong> ${escapeHtml(quote.notes)}</p>`
              : ""
          }
        </div>
      </div>
      <div class="totals">
        <table>
          <tr><td class="label">Subtotal</td><td class="num">₹ ${formatInr(quote.subtotal)}</td></tr>
          <tr><td class="label">Freight</td><td class="num">₹ ${formatInr(quote.freightAmount)}</td></tr>
          <tr><td class="label">Loading</td><td class="num">₹ ${formatInr(quote.loadingCharges)}</td></tr>
          <tr><td class="label">GST</td><td class="num">${gstValue}</td></tr>
          <tr class="grand"><td>Total Estimate Value</td><td class="num">₹ ${formatInr(quote.total)}</td></tr>
          ${advanceAndFinalRows}
        </table>
      </div>
    </div>

    <div class="signatures">
      <div class="sig-block"><div class="sig-line">Buyer&apos;s Representative</div></div>
      <div class="sig-block"><div class="sig-line">Signature</div></div>
      <div class="sig-block"><div class="sig-line">Booking Representative</div></div>
    </div>

    ${
      options?.archived && options.sentAt
        ? `<p class="footnote">Sent to customer on ${formatDateTime(options.sentAt)}${
            options.sentVia ? ` via ${escapeHtml(options.sentVia.replaceAll("_", " "))}` : ""
          }. This copy is stored on the lead for your records.</p>`
        : `<p class="footnote">Computer-generated SS METALS quotation. Use Print → Save as PDF to download.</p>`
    }
  </div>
</body>
</html>`;
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function normalizeGstPercentLabel(value: string | { toString(): string } | null | undefined) {
  const n = Number(value?.toString() ?? "18");
  if (!Number.isFinite(n) || n < 0) return "18";
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

/** Line amount after applying the line GST percentage. */
function amountInclusiveOfGst(
  amount: string | { toString(): string },
  gstPercentLabel: string,
) {
  const base = Number(amount.toString());
  const pct = Number(gstPercentLabel);
  if (!Number.isFinite(base)) return "0.00";
  if (!Number.isFinite(pct) || pct <= 0) return base.toFixed(2);
  return (base * (1 + pct / 100)).toFixed(2);
}
