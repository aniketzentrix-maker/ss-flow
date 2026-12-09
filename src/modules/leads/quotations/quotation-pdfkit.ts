import { existsSync } from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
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
import {
  STANDARD_QUOTATION_TERMS,
  type QuotationRenderOptions,
} from "@/modules/leads/quotations/pdf-html";
import { AppError } from "@/lib/errors";

type Quote = NonNullable<Awaited<ReturnType<typeof quotationDetail>>>;

const NAVY = "#0b2a4a";
const NAVY_SOFT = "#1e3a5f";
const BORDER = "#9eb6d1";
const TEXT = "#152033";
const MUTED = "#4b5c70";
const MIN_LINE_ROWS = 5;

const PAGE_MARGIN = 28;
const FOOTER_HEIGHT = 28;
const TABLE_HEADER_H = 36;
const TABLE_ROW_MIN_H = 26;
/** Helvetica/WinAnsi cannot render ₹; use Rs. so headers/totals stay correct. */
const INR = "Rs.";

type Col = {
  key: string;
  /** Multi-line ALL-CAPS header lines (drawn centered in the navy band). */
  headerLines: string[];
  width: number;
  align?: "left" | "right" | "center";
  bold?: boolean;
  /** Keep cell text on one line when possible. */
  nowrap?: boolean;
};

/**
 * Full-bleed A4 content width (~539pt). Material column takes the surplus so
 * money columns stay single-line and the grid matches the HTML quotation table.
 */
const TABLE_WIDTH = 595.28 - PAGE_MARGIN * 2;
const COLS: Col[] = (() => {
  const fixed: Array<Omit<Col, "width"> & { width: number }> = [
    { key: "sno", headerLines: ["#"], width: 16, align: "center" },
    { key: "desc", headerLines: ["MATERIAL /", "DESCRIPTION"], width: 0, align: "left", bold: true },
    { key: "grade", headerLines: ["GRADE"], width: 28, align: "center" },
    { key: "size", headerLines: ["SIZE"], width: 34, align: "center" },
    { key: "qty", headerLines: ["QTY"], width: 42, align: "center", nowrap: true },
    { key: "weight", headerLines: ["WEIGHT"], width: 44, align: "center", nowrap: true },
    { key: "rate", headerLines: [`OFFER (${INR})`], width: 50, align: "center", nowrap: true },
    { key: "vog", headerLines: ["VALUE OF", "GOODS"], width: 54, align: "center", nowrap: true },
    { key: "gst", headerLines: ["GST"], width: 24, align: "center" },
    {
      key: "amt",
      headerLines: ["AMOUNT,", "INCLUSIVE", "OF GST"],
      width: 58,
      align: "center",
      nowrap: true,
    },
    { key: "delivery", headerLines: ["EXPECTED", "DELIVERY"], width: 42, align: "center" },
  ];
  const used = fixed.reduce((sum, col) => sum + (col.key === "desc" ? 0 : col.width), 0);
  return fixed.map((col) =>
    col.key === "desc" ? { ...col, width: Math.max(120, TABLE_WIDTH - used) } : col,
  );
})();

function formatDate(value: Date | string) {
  return formatDateIst(value);
}

function formatDateTime(value: Date | string) {
  return formatDateTimeIst(value);
}

function formatInr(value: string | { toString(): string }) {
  const n = Number(value.toString());
  if (!Number.isFinite(n)) return value.toString();
  return n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function normalizeGstPercentLabel(value: string | { toString(): string } | null | undefined) {
  const n = Number(value?.toString() ?? "18");
  if (!Number.isFinite(n) || n < 0) return "18";
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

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

function offerUnitLabel(item: Quote["items"][number]) {
  const pricingBasis = String(
    item.pricingBasis ??
      (item.leadItem && "pricingBasis" in item.leadItem ? item.leadItem.pricingBasis : "") ??
      "",
  )
    .trim()
    .toUpperCase();
  if (pricingBasis === "PER_KG") return "kg";
  if (pricingBasis === "PER_PIECE" || pricingBasis === "PER_PCS") return "pcs";
  const uom = normalizeUom(item.uom);
  if (uom === "PCS") return "pcs";
  if (uom === "KG" || uom === "MT") return "kg";
  return "kg";
}

function weightLabel(item: Quote["items"][number]) {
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
  return weightRaw ? `${weightRaw} kg` : "—";
}

function resolveLogoPath() {
  const candidates = [
    path.join(process.cwd(), "public", "brand", SS_METALS_LETTERHEAD.logoFile),
    path.join(process.cwd(), "SS-Flow", "public", "brand", SS_METALS_LETTERHEAD.logoFile),
  ];
  return candidates.find((filePath) => existsSync(filePath)) ?? null;
}

type LineRow = Record<string, string>;

function buildLineRows(quote: Quote): LineRow[] {
  const rows: LineRow[] = quote.items.map((item, index) => {
    const line = quotationLinePresentation({
      description: item.description,
      grade: item.grade,
      size: item.size,
      product: item.product,
      leadItem: item.leadItem,
    });
    const deliveryBy = item.expectedDeliveryDate ?? item.leadItem?.expectedDeliveryDate ?? null;
    const gstPct = normalizeGstPercentLabel(item.gstPercent ?? quote.gstPercent);
    return {
      sno: String(index + 1),
      desc: line.title,
      grade: line.grade || "—",
      size: line.size || "—",
      qty: `${item.qty.toString()} ${formatUomLabel(item.uom)}`,
      weight: weightLabel(item),
      rate: `${formatInr(item.rate)}/${offerUnitLabel(item)}`,
      vog: formatInr(item.amount),
      gst: `${gstPct}%`,
      amt: formatInr(amountInclusiveOfGst(item.amount, gstPct)),
      delivery: deliveryBy ? formatDate(deliveryBy) : "—",
    };
  });

  while (rows.length < MIN_LINE_ROWS) {
    rows.push({
      sno: String(rows.length + 1),
      desc: "",
      grade: "",
      size: "",
      qty: "",
      weight: "",
      rate: "",
      vog: "",
      gst: "",
      amt: "",
      delivery: "",
    });
  }
  return rows;
}

function contentBottom(doc: PDFKit.PDFDocument) {
  return doc.page.height - PAGE_MARGIN - FOOTER_HEIGHT;
}

function ensureSpace(doc: PDFKit.PDFDocument, needed: number) {
  if (doc.y + needed <= contentBottom(doc)) return;
  doc.addPage();
}

function drawWrappedText(
  doc: PDFKit.PDFDocument,
  text: string,
  x: number,
  y: number,
  width: number,
  options: {
    fontSize?: number;
    color?: string;
    font?: string;
    align?: "left" | "center" | "right" | "justify";
  } = {},
) {
  const fontSize = options.fontSize ?? 9;
  const font = options.font ?? "Helvetica";
  doc.font(font).fontSize(fontSize).fillColor(options.color ?? TEXT);
  const height = doc.heightOfString(text, { width, align: options.align });
  doc.text(text, x, y, { width, align: options.align, lineBreak: true });
  return height;
}

function drawCard(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  width: number,
  title: string,
  rows: Array<{ label: string; value: string; emphasize?: boolean; valueLines?: string[] }>,
) {
  const pad = 8;
  const headerH = 22;
  let bodyH = pad;
  for (const row of rows) {
    const valueText = row.valueLines?.join("\n") || row.value;
    doc.font("Helvetica").fontSize(8.5);
    const h = Math.max(
      12,
      doc.heightOfString(valueText, { width: width - pad * 2 - 78 }),
    );
    bodyH += h + 4;
  }
  bodyH += pad;
  const totalH = headerH + bodyH;

  ensureSpace(doc, totalH + 4);
  const top = doc.y;

  doc.roundedRect(x, top, width, totalH, 6).strokeColor(BORDER).lineWidth(1).stroke();
  doc.save();
  doc.rect(x, top, width, headerH).fill(NAVY);
  doc.restore();
  doc
    .font("Helvetica-Bold")
    .fontSize(9)
    .fillColor("#ffffff")
    .text(title.toUpperCase(), x + pad, top + 6, { width: width - pad * 2 });

  let cursor = top + headerH + pad;
  for (const row of rows) {
    const labelColor = row.emphasize ? NAVY : MUTED;
    const valueColor = row.emphasize ? NAVY : TEXT;
    const valueText = row.valueLines?.join("\n") || row.value;
    doc.font("Helvetica-Bold").fontSize(8.5).fillColor(labelColor).text(row.label, x + pad, cursor, {
      width: 72,
      lineBreak: false,
    });
    const h = drawWrappedText(doc, valueText, x + pad + 78, cursor, width - pad * 2 - 78, {
      fontSize: 9,
      color: valueColor,
      font: row.emphasize ? "Helvetica-Bold" : "Helvetica",
    });
    cursor += Math.max(12, h) + 4;
  }

  doc.y = top + totalH + 8;
  return totalH + 8;
}

function tableWidth() {
  return COLS.reduce((sum, col) => sum + col.width, 0);
}

function drawTableHeader(doc: PDFKit.PDFDocument, x: number, y: number) {
  const tableW = tableWidth();
  doc.save();
  doc.rect(x, y, tableW, TABLE_HEADER_H).fill(NAVY);
  doc.restore();

  let cx = x;
  for (const col of COLS) {
    const label = col.headerLines.join("\n");
    doc.font("Helvetica-Bold").fontSize(6.5).fillColor("#ffffff");
    const textH = doc.heightOfString(label, { width: col.width - 4, align: "center" });
    const textY = y + Math.max(2, (TABLE_HEADER_H - textH) / 2);
    doc.text(label, cx + 2, textY, {
      width: col.width - 4,
      align: "center",
      lineGap: 0,
    });
    // Absolute cell draws still advance flow cursors — pin them back.
    doc.x = x;
    doc.y = y;
    cx += col.width;
  }

  // Continuous outer + column grid over the navy header
  doc.rect(x, y, tableW, TABLE_HEADER_H).strokeColor(NAVY).lineWidth(0.8).stroke();
  cx = x;
  for (const col of COLS) {
    doc
      .moveTo(cx, y)
      .lineTo(cx, y + TABLE_HEADER_H)
      .strokeColor(NAVY)
      .lineWidth(0.6)
      .stroke();
    cx += col.width;
  }
  doc
    .moveTo(x + tableW, y)
    .lineTo(x + tableW, y + TABLE_HEADER_H)
    .strokeColor(NAVY)
    .lineWidth(0.6)
    .stroke();

  doc.x = x;
  doc.y = y;
  return TABLE_HEADER_H;
}

function measureRowHeight(doc: PDFKit.PDFDocument, row: LineRow) {
  let max = TABLE_ROW_MIN_H;
  for (const col of COLS) {
    const raw = (row[col.key] || "").trim();
    if (!raw) continue;
    doc.font(col.bold ? "Helvetica-Bold" : "Helvetica").fontSize(8);
    if (col.nowrap) {
      max = Math.max(max, TABLE_ROW_MIN_H);
      continue;
    }
    const h = doc.heightOfString(raw, { width: col.width - 6 }) + 10;
    if (h > max) max = h;
  }
  return Math.min(max, 64);
}

function drawTableRow(doc: PDFKit.PDFDocument, x: number, y: number, row: LineRow, rowH: number) {
  const tableW = tableWidth();
  let cx = x;

  for (const col of COLS) {
    const raw = row[col.key] ?? "";
    const value = raw.trim() ? raw : " ";
    doc.font(col.bold ? "Helvetica-Bold" : "Helvetica").fontSize(8).fillColor(TEXT);

    if (col.nowrap) {
      // Shrink slightly rather than wrapping money/qty across lines.
      let size = 8;
      while (size > 5.5 && doc.widthOfString(value) > col.width - 5) {
        size -= 0.5;
        doc.fontSize(size);
      }
      const textH = doc.currentLineHeight();
      const textY = y + (rowH - textH) / 2;
      doc.text(value, cx + 2, textY, {
        width: col.width - 4,
        align: col.align ?? "center",
        lineBreak: false,
      });
    } else {
      const textH = doc.heightOfString(value, {
        width: col.width - 6,
        align: col.align ?? "left",
      });
      const textY = y + Math.max(3, (rowH - textH) / 2);
      doc.text(value, cx + 3, textY, {
        width: col.width - 6,
        align: col.align ?? "left",
        height: rowH - 4,
        ellipsis: true,
      });
    }

    doc.x = x;
    doc.y = y;
    cx += col.width;
  }

  // Full spreadsheet grid (shared edges → no gaps between rows)
  doc.rect(x, y, tableW, rowH).strokeColor(BORDER).lineWidth(0.7).stroke();
  cx = x;
  for (const col of COLS) {
    doc
      .moveTo(cx, y)
      .lineTo(cx, y + rowH)
      .strokeColor(BORDER)
      .lineWidth(0.7)
      .stroke();
    cx += col.width;
  }
  doc
    .moveTo(x + tableW, y)
    .lineTo(x + tableW, y + rowH)
    .strokeColor(BORDER)
    .lineWidth(0.7)
    .stroke();

  doc.x = x;
  doc.y = y;
}

function drawItemsTable(doc: PDFKit.PDFDocument, rows: LineRow[]) {
  const x = PAGE_MARGIN;
  const tableW = tableWidth();

  const startTable = () => {
    ensureSpace(doc, TABLE_HEADER_H + TABLE_ROW_MIN_H);
    const headerY = doc.y;
    drawTableHeader(doc, x, headerY);
    doc.y = headerY + TABLE_HEADER_H;
  };

  startTable();

  for (const row of rows) {
    const rowH = measureRowHeight(doc, row);
    if (doc.y + rowH > contentBottom(doc)) {
      doc.addPage();
      startTable();
    }
    drawTableRow(doc, x, doc.y, row, rowH);
    doc.y += rowH;
  }

  doc.y += 10;
  return tableW;
}

function drawTermsAndTotals(
  doc: PDFKit.PDFDocument,
  quote: Quote,
  leftWidth: number,
) {
  const gap = 10;
  const totalsW = 200;
  const termsW = leftWidth - totalsW - gap;
  const x = PAGE_MARGIN;

  const tax = quote.taxBreakup as { gstAmount?: string } | null;
  const gstAmount = tax?.gstAmount ?? null;
  const gstValue =
    gstAmount != null && gstAmount !== "" ? `${INR} ${formatInr(gstAmount)}` : "—";

  const advanceRaw = quote.lead.advancePayment?.toString() ?? "0";
  const advanceAmount = Number(advanceRaw);
  const hasAdvance = Number.isFinite(advanceAmount) && advanceAmount > 0;
  const totalEstimate = Number(quote.total);
  const finalAfterAdvance =
    hasAdvance && Number.isFinite(totalEstimate)
      ? Math.max(0, totalEstimate - advanceAmount)
      : null;

  const totalRows: Array<{ label: string; value: string; grand?: boolean; soft?: boolean }> = [
    { label: "Subtotal", value: `${INR} ${formatInr(quote.subtotal)}` },
    { label: "Freight", value: `${INR} ${formatInr(quote.freightAmount)}` },
    { label: "Loading", value: `${INR} ${formatInr(quote.loadingCharges)}` },
    { label: "GST", value: gstValue },
    { label: "Total Estimate Value", value: `${INR} ${formatInr(quote.total)}`, grand: true },
  ];
  if (hasAdvance && finalAfterAdvance != null) {
    totalRows.push(
      { label: "Advance Amount", value: `${INR} ${formatInr(advanceRaw)}` },
      {
        label: "Final Amount",
        value: `${INR} ${formatInr(finalAfterAdvance.toFixed(2))}`,
        grand: true,
        soft: true,
      },
    );
  }

  const termsLines: string[] = [...STANDARD_QUOTATION_TERMS];
  if (quote.notes?.trim()) termsLines.push(`Notes: ${quote.notes.trim()}`);

  doc.font("Helvetica").fontSize(8);
  let termsBodyH = 10;
  termsLines.forEach((term, i) => {
    const text = term.startsWith("Notes:") ? term : `${i + 1}. ${term}`;
    termsBodyH += doc.heightOfString(text, { width: termsW - 16 }) + 6;
  });
  const termsH = 22 + termsBodyH + 8;
  const totalsH = 8 + totalRows.length * 22;
  const blockH = Math.max(termsH, totalsH);

  ensureSpace(doc, blockH + 8);
  const top = doc.y;

  // Terms card
  doc.roundedRect(x, top, termsW, termsH, 6).strokeColor(BORDER).lineWidth(1).stroke();
  doc.save();
  doc.rect(x, top, termsW, 22).fill(NAVY);
  doc.restore();
  doc
    .font("Helvetica-Bold")
    .fontSize(9)
    .fillColor("#ffffff")
    .text("TERMS & CONDITIONS", x + 8, top + 6, { width: termsW - 16 });

  let ty = top + 28;
  STANDARD_QUOTATION_TERMS.forEach((term, i) => {
    const text = `${i + 1}. ${term}`;
    const h = drawWrappedText(doc, text, x + 8, ty, termsW - 16, {
      fontSize: 8,
      color: "#2a3a4d",
    });
    ty += h + 6;
  });
  if (quote.notes?.trim()) {
    drawWrappedText(doc, `Notes: ${quote.notes.trim()}`, x + 8, ty, termsW - 16, {
      fontSize: 8,
      color: MUTED,
      font: "Helvetica",
    });
  }

  // Totals card
  const tx = x + termsW + gap;
  doc.roundedRect(tx, top, totalsW, totalsH, 6).strokeColor(BORDER).lineWidth(1).stroke();
  let ry = top;
  for (const row of totalRows) {
    if (row.grand) {
      doc.save();
      doc.rect(tx, ry, totalsW, 22).fill(row.soft ? NAVY_SOFT : NAVY);
      doc.restore();
      doc
        .font("Helvetica-Bold")
        .fontSize(9)
        .fillColor("#ffffff")
        .text(row.label, tx + 8, ry + 6, { width: totalsW - 90, lineBreak: false });
      doc.text(row.value, tx + 8, ry + 6, { width: totalsW - 16, align: "right", lineBreak: false });
    } else {
      doc
        .font("Helvetica")
        .fontSize(9)
        .fillColor(MUTED)
        .text(row.label, tx + 8, ry + 6, { width: totalsW - 90, lineBreak: false });
      doc
        .fillColor(TEXT)
        .text(row.value, tx + 8, ry + 6, { width: totalsW - 16, align: "right", lineBreak: false });
      doc
        .moveTo(tx, ry + 22)
        .lineTo(tx + totalsW, ry + 22)
        .strokeColor("#d7e2ef")
        .lineWidth(0.5)
        .stroke();
    }
    ry += 22;
  }

  doc.y = top + blockH + 16;
}

function drawSignatures(doc: PDFKit.PDFDocument) {
  ensureSpace(doc, 70);
  const labels = ["Buyer's Representative", "Signature", "Booking Representative"];
  const gap = 16;
  const usable = doc.page.width - PAGE_MARGIN * 2;
  const colW = (usable - gap * 2) / 3;
  const top = doc.y + 24;

  labels.forEach((label, i) => {
    const x = PAGE_MARGIN + i * (colW + gap);
    doc
      .moveTo(x + 8, top)
      .lineTo(x + colW - 8, top)
      .strokeColor("#7f90a3")
      .lineWidth(1)
      .stroke();
    doc
      .font("Helvetica-Bold")
      .fontSize(8.5)
      .fillColor(NAVY_SOFT)
      .text(label, x, top + 8, { width: colW, align: "center" });
  });

  doc.y = top + 28;
}

function drawLetterhead(doc: PDFKit.PDFDocument, quote: Quote, logoPath: string | null) {
  const leftX = PAGE_MARGIN;
  const top = PAGE_MARGIN;
  const logoSize = 52;

  if (logoPath) {
    try {
      doc.image(logoPath, leftX, top, { width: logoSize, height: logoSize });
    } catch {
      drawLogoFallback(doc, leftX, top, logoSize);
    }
  } else {
    drawLogoFallback(doc, leftX, top, logoSize);
  }

  const centerX = leftX + logoSize + 10;
  const centerW = doc.page.width - PAGE_MARGIN * 2 - logoSize - 10 - 110;
  doc
    .font("Helvetica-Bold")
    .fontSize(11)
    .fillColor(NAVY)
    .text(SS_METALS_LETTERHEAD.documentTitle, centerX, top, {
      width: centerW,
      align: "center",
      underline: true,
    });
  doc
    .font("Helvetica-Bold")
    .fontSize(18)
    .fillColor(NAVY)
    .text(SS_METALS_LETTERHEAD.companyName, centerX, top + 16, {
      width: centerW,
      align: "center",
    });
  doc
    .font("Helvetica-Bold")
    .fontSize(8)
    .fillColor("#243447")
    .text(SS_METALS_LETTERHEAD.addressLine, centerX, top + 38, {
      width: centerW,
      align: "center",
    });
  doc
    .font("Helvetica")
    .fontSize(8)
    .fillColor(MUTED)
    .text(`Tel. ${SS_METALS_LETTERHEAD.phones.join(", ")}`, centerX, top + 50, {
      width: centerW,
      align: "center",
    });
  doc.text(SS_METALS_LETTERHEAD.email, centerX, top + 60, {
    width: centerW,
    align: "center",
  });

  const rightX = doc.page.width - PAGE_MARGIN - 110;
  doc.roundedRect(rightX, top, 110, 34, 4).strokeColor(NAVY).lineWidth(1.2).stroke();
  doc
    .font("Helvetica-Bold")
    .fontSize(9)
    .fillColor(NAVY)
    .text(SS_METALS_LETTERHEAD.msmeLabel, rightX, top + 5, { width: 110, align: "center" });
  doc
    .fontSize(6)
    .text(SS_METALS_LETTERHEAD.msmeSubtitle, rightX + 4, top + 17, {
      width: 102,
      align: "center",
    });
  doc
    .font("Helvetica-Bold")
    .fontSize(9)
    .fillColor(NAVY_SOFT)
    .text(quote.quotationNumber, rightX, top + 42, { width: 110, align: "right" });
  doc
    .font("Helvetica")
    .fontSize(8)
    .fillColor(MUTED)
    .text(`Version ${quote.version}`, rightX, top + 54, { width: 110, align: "right" });

  const ruleY = top + 78;
  doc
    .moveTo(PAGE_MARGIN, ruleY)
    .lineTo(doc.page.width - PAGE_MARGIN, ruleY)
    .strokeColor(NAVY)
    .lineWidth(2.5)
    .stroke();
  doc.y = ruleY + 12;
}

function drawLogoFallback(doc: PDFKit.PDFDocument, x: number, y: number, size: number) {
  doc.save();
  doc.roundedRect(x, y, size, size, 8).fill(NAVY);
  doc
    .font("Helvetica-Bold")
    .fontSize(16)
    .fillColor("#d4a017")
    .text("SS", x, y + size / 2 - 8, { width: size, align: "center" });
  doc.restore();
}

function stampFooters(doc: PDFKit.PDFDocument, footnote: string) {
  const range = doc.bufferedPageRange();
  const pageCount = range.count;
  for (let i = 0; i < pageCount; i++) {
    doc.switchToPage(range.start + i);
    // Footers sit in the bottom margin; clear it so PDFKit does not auto-add pages.
    const margins = doc.page.margins;
    const prevBottom = margins.bottom;
    margins.bottom = 0;
    const y = doc.page.height - PAGE_MARGIN + 2;
    doc
      .font("Helvetica")
      .fontSize(7.5)
      .fillColor("#667085")
      .text(footnote, PAGE_MARGIN, y, {
        width: doc.page.width - PAGE_MARGIN * 2 - 80,
        lineBreak: false,
      });
    doc.text(`Page ${i + 1} of ${pageCount}`, PAGE_MARGIN, y, {
      width: doc.page.width - PAGE_MARGIN * 2,
      align: "right",
      lineBreak: false,
    });
    margins.bottom = prevBottom;
  }
}

function partyLines(party: QuotationParty | null | undefined) {
  if (!party?.name) return { value: "—" };
  const lines = [party.name];
  if (party.phone?.trim()) lines.push(party.phone.trim());
  return { value: lines[0], valueLines: lines };
}

async function renderQuotationPdf(
  quote: Quote,
  options: QuotationRenderOptions & { crm: QuotationParty | null; plantHead: QuotationParty | null },
): Promise<Buffer> {
  const logoPath = resolveLogoPath();
  const doc = new PDFDocument({
    size: "A4",
    margins: {
      top: PAGE_MARGIN,
      left: PAGE_MARGIN,
      right: PAGE_MARGIN,
      // Keep bottom margin clear of the footer band so auto page-breaks stay correct.
      bottom: PAGE_MARGIN + FOOTER_HEIGHT,
    },
    bufferPages: true,
    autoFirstPage: true,
    info: {
      Title: `${quote.quotationNumber} v${quote.version}`,
      Author: SS_METALS_LETTERHEAD.companyName,
      Creator: "SS-Flow",
    },
  });

  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));

  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const customerName = quote.lead.companyName || quote.lead.customerName || "Customer";
  const footnote =
    options.archived && options.sentAt
      ? `Sent to customer on ${formatDateTime(options.sentAt)}${
          options.sentVia ? ` via ${options.sentVia.replaceAll("_", " ")}` : ""
        }. This copy is stored on the lead for your records.`
      : "Computer-generated SS METALS quotation.";

  drawLetterhead(doc, quote, logoPath);

  const cardGap = 10;
  const cardW = (doc.page.width - PAGE_MARGIN * 2 - cardGap) / 2;
  const cardsTop = doc.y;
  const leftH = (() => {
    doc.y = cardsTop;
    return drawCard(doc, PAGE_MARGIN, cardsTop, cardW, "Ship To", [
      { label: "Customer Name", value: customerName },
      { label: "Phone", value: quote.lead.phone?.trim() || "—" },
      { label: "Email", value: quote.lead.email?.trim() || "—" },
      { label: "GST No", value: quote.lead.gstin?.trim() || "N/A" },
      { label: "Address", value: quote.lead.address?.trim() || "—" },
    ]);
  })();

  const rightStartY = cardsTop;
  doc.y = rightStartY;
  // Temporarily draw right card without disturbing left cursor — recompute with absolute y.
  {
    const rows = [
      { label: "CRM", ...partyLines(options.crm) },
      { label: "Plant Head", ...partyLines(options.plantHead) },
      { label: "Date", value: formatDate(quote.createdAt) },
      {
        label: "Valid Until",
        value: formatDateTime(quote.validUntil),
        emphasize: true,
      },
    ];
    // drawCard uses doc.y; set position for right column by drawing at absolute coords.
    // Override: manually set doc.y before draw for right card only.
    const savedY = doc.y;
    doc.y = rightStartY;
    // Use a one-off absolute drawer for the right card at PAGE_MARGIN + cardW + gap
    const x = PAGE_MARGIN + cardW + cardGap;
    const pad = 8;
    const headerH = 22;
    let bodyH = pad;
    for (const row of rows) {
      const valueText = ("valueLines" in row && row.valueLines ? row.valueLines.join("\n") : row.value) as string;
      doc.font("Helvetica").fontSize(8.5);
      bodyH += Math.max(12, doc.heightOfString(valueText, { width: cardW - pad * 2 - 78 })) + 4;
    }
    bodyH += pad;
    const totalH = headerH + bodyH;
    doc.roundedRect(x, rightStartY, cardW, totalH, 6).strokeColor(BORDER).lineWidth(1).stroke();
    doc.save();
    doc.rect(x, rightStartY, cardW, headerH).fill(NAVY);
    doc.restore();
    doc
      .font("Helvetica-Bold")
      .fontSize(9)
      .fillColor("#ffffff")
      .text("QUOTATION DETAILS", x + pad, rightStartY + 6, { width: cardW - pad * 2 });
    let cursor = rightStartY + headerH + pad;
    for (const row of rows) {
      const valueText = ("valueLines" in row && row.valueLines ? row.valueLines.join("\n") : row.value) as string;
      const emphasize = Boolean("emphasize" in row && row.emphasize);
      doc
        .font("Helvetica-Bold")
        .fontSize(8.5)
        .fillColor(emphasize ? NAVY : MUTED)
        .text(row.label, x + pad, cursor, { width: 72, lineBreak: false });
      const h = drawWrappedText(doc, valueText, x + pad + 78, cursor, cardW - pad * 2 - 78, {
        fontSize: 9,
        color: emphasize ? NAVY : TEXT,
        font: emphasize ? "Helvetica-Bold" : "Helvetica",
      });
      cursor += Math.max(12, h) + 4;
    }
    doc.y = Math.max(savedY, rightStartY + totalH + 8, cardsTop + leftH);
  }

  drawItemsTable(doc, buildLineRows(quote));
  drawTermsAndTotals(doc, quote, doc.page.width - PAGE_MARGIN * 2);
  drawSignatures(doc);
  stampFooters(doc, footnote);

  doc.end();
  const pdf = await done;
  if (!pdf.length || pdf.subarray(0, 4).toString() !== "%PDF") {
    throw new Error("PDFKit returned an empty or invalid PDF buffer");
  }
  return pdf;
}

/** Resolve parties and render quotation PDF via ESM PDFKit (Vercel-safe). */
export async function buildQuotationPdfBuffer(
  quote: Quote,
  options?: QuotationRenderOptions,
): Promise<Buffer> {
  const crm =
    options?.crm ??
    (options?.crmUserId ? await resolveCrmPartyForUserId(options.crmUserId) : null) ??
    resolveCrmParty(quote.createdBy);
  const plantHead =
    options?.plantHead !== undefined
      ? options.plantHead
      : await resolvePlantHeadParty(quote.plantId);

  try {
    return await renderQuotationPdf(quote, {
      ...options,
      crm,
      plantHead,
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    const detail = error instanceof Error ? error.message : String(error);
    console.error("[quotation-pdfkit] render failed", error);
    throw new AppError(500, "PDF_RENDER_FAILED", `Could not generate the quotation PDF (${detail}).`);
  }
}
