import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import pdfmake from "pdfmake";
import type { Content, ContentTable, TableCell, TDocumentDefinitions } from "pdfmake/interfaces";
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

const LOGO_VFS_NAME = "ss-metals-logo.png";

let fontsRegistered = false;
let activeFontFamily = "Helvetica";

const nodeRequire = createRequire(path.join(process.cwd(), "package.json"));

type PdfMakeVfs = {
  existsSync: (filename: string) => boolean;
  writeFileSync: (filename: string, content: Buffer) => void;
};

type PdfMakeRuntime = typeof pdfmake & {
  sharedVirtualfs: PdfMakeVfs;
};

const pdfMake = pdfmake as PdfMakeRuntime;

/** Standard PDF fonts — always available on Vercel (no TTF files needed). */
const HELVETICA_FONTS = {
  Helvetica: {
    normal: "Helvetica",
    bold: "Helvetica-Bold",
    italics: "Helvetica-Oblique",
    bolditalics: "Helvetica-BoldOblique",
  },
} as const;

function tryLoadRobotoIntoVfs(): boolean {
  try {
    const Roboto = nodeRequire("pdfmake/fonts/Roboto") as {
      Roboto: Record<"normal" | "bold" | "italics" | "bolditalics", string>;
    };
    const mapping = [
      ["normal", "Roboto-Regular.ttf"],
      ["bold", "Roboto-Medium.ttf"],
      ["italics", "Roboto-Italic.ttf"],
      ["bolditalics", "Roboto-MediumItalic.ttf"],
    ] as const;

    for (const [style, vfsName] of mapping) {
      const filePath = Roboto.Roboto[style];
      if (!filePath || !existsSync(filePath)) return false;
      pdfMake.sharedVirtualfs.writeFileSync(vfsName, readFileSync(filePath));
    }

    pdfMake.addFonts({
      Roboto: {
        normal: "Roboto-Regular.ttf",
        bold: "Roboto-Medium.ttf",
        italics: "Roboto-Italic.ttf",
        bolditalics: "Roboto-MediumItalic.ttf",
      },
    });
    return true;
  } catch (error) {
    console.warn("[quotation-pdfmake] Roboto unavailable, using Helvetica", error);
    return false;
  }
}

function ensureFonts() {
  if (fontsRegistered) return;

  // Block remote fetches; allow vfs-relative names + packaged assets on disk.
  pdfMake.setUrlAccessPolicy((url: string) => url.startsWith("data:"));
  pdfMake.setLocalAccessPolicy((filePath: string) => {
    if (!filePath.includes("/") && !filePath.includes("\\")) return true;
    if (filePath.startsWith("data:")) return true;
    const normalized = path.normalize(filePath).replaceAll("\\", "/").toLowerCase();
    return (
      normalized.includes("/pdfmake/fonts/") ||
      normalized.includes("/public/brand/")
    );
  });

  pdfMake.addFonts(HELVETICA_FONTS);
  activeFontFamily = tryLoadRobotoIntoVfs() ? "Roboto" : "Helvetica";
  fontsRegistered = true;
}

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

function ensureBrandLogoInVfs(): boolean {
  if (pdfMake.sharedVirtualfs.existsSync(LOGO_VFS_NAME)) return true;
  const candidates = [
    path.join(process.cwd(), "public", "brand", SS_METALS_LETTERHEAD.logoFile),
    path.join(process.cwd(), "SS-Flow", "public", "brand", SS_METALS_LETTERHEAD.logoFile),
  ];
  for (const filePath of candidates) {
    try {
      if (!existsSync(filePath)) continue;
      pdfMake.sharedVirtualfs.writeFileSync(LOGO_VFS_NAME, readFileSync(filePath));
      return true;
    } catch {
      // try next path
    }
  }
  return false;
}

function partyStack(party: QuotationParty | null | undefined): Content {
  if (!party?.name) return { text: "—", fontSize: 9 };
  const stack: Content[] = [{ text: party.name, fontSize: 9, bold: true, color: TEXT }];
  const phone = party.phone?.trim();
  if (phone) {
    stack.push({ text: phone, fontSize: 8, color: MUTED, margin: [0, 1, 0, 0] });
  }
  return { stack };
}

function textCell(
  text: string,
  opts?: { bold?: boolean; color?: string; fontSize?: number; align?: "left" | "right" | "center" },
): TableCell {
  return {
    text,
    fontSize: opts?.fontSize ?? 9,
    bold: opts?.bold,
    color: opts?.color ?? TEXT,
    alignment: opts?.align ?? "left",
    border: [false, false, false, false],
    margin: [0, 1, 0, 1],
  };
}

function kvRow(label: string, value: TableCell, emphasize = false): TableCell[] {
  return [
    {
      text: label,
      fontSize: 8.5,
      color: emphasize ? NAVY : MUTED,
      bold: true,
      border: [false, false, false, false],
      margin: [0, 1, 6, 1],
    },
    value,
  ];
}

function cardBlock(title: string, bodyRows: TableCell[][]): Content {
  return {
    table: {
      widths: ["*"],
      body: [
        [
          {
            text: title,
            fillColor: NAVY,
            color: "#ffffff",
            bold: true,
            fontSize: 9,
            characterSpacing: 0.6,
            margin: [8, 6, 8, 6],
            border: [false, false, false, false],
          },
        ],
        [
          {
            table: {
              widths: [78, "*"],
              body: bodyRows,
            },
            layout: "noBorders",
            margin: [6, 6, 6, 6],
            border: [false, false, false, false],
          },
        ],
      ],
    },
    layout: {
      hLineWidth: () => 1,
      vLineWidth: () => 1,
      hLineColor: () => BORDER,
      vLineColor: () => BORDER,
    },
  };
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

function headerCell(text: string, fontSize = 7.5): TableCell {
  return {
    text,
    alignment: "center",
    fillColor: NAVY,
    color: "#ffffff",
    bold: true,
    fontSize,
    margin: [2, 4, 2, 4],
  };
}

function buildItemsTable(quote: Quote): ContentTable {
  const header: TableCell[] = [
    headerCell("#"),
    headerCell("Material / Description"),
    headerCell("Grade"),
    headerCell("Size"),
    headerCell("Qty"),
    headerCell("Weight"),
    headerCell("Offer (₹)"),
    headerCell("Value of\nGoods", 7),
    headerCell("GST"),
    headerCell("Amount,\nincl. GST", 7),
    headerCell("Expected\nDelivery", 7),
  ];

  const rows: TableCell[][] = [header];

  quote.items.forEach((item, index) => {
    const line = quotationLinePresentation({
      description: item.description,
      grade: item.grade,
      size: item.size,
      product: item.product,
      leadItem: item.leadItem,
    });
    const deliveryBy = item.expectedDeliveryDate ?? item.leadItem?.expectedDeliveryDate ?? null;
    const deliveryLabel = deliveryBy ? formatDate(deliveryBy) : "—";
    const gstPct = normalizeGstPercentLabel(item.gstPercent ?? quote.gstPercent);
    const amountInclusive = amountInclusiveOfGst(item.amount, gstPct);
    const offerLabel = `${formatInr(item.rate)}/${offerUnitLabel(item)}`;

    const cell = (
      text: string,
      opts?: { align?: "left" | "right" | "center"; bold?: boolean },
    ): TableCell => ({
      text,
      fontSize: 8,
      alignment: opts?.align ?? "left",
      bold: opts?.bold,
      color: TEXT,
      margin: [2, 4, 2, 4],
    });

    rows.push([
      cell(String(index + 1), { align: "center" }),
      cell(line.title, { bold: true }),
      cell(line.grade || "—"),
      cell(line.size || "—"),
      cell(`${item.qty.toString()} ${formatUomLabel(item.uom)}`, { align: "right" }),
      cell(weightLabel(item), { align: "right" }),
      cell(offerLabel, { align: "right" }),
      cell(formatInr(item.amount), { align: "right" }),
      cell(`${gstPct}%`, { align: "center" }),
      cell(formatInr(amountInclusive), { align: "right" }),
      cell(deliveryLabel, { align: "center" }),
    ]);
  });

  while (rows.length - 1 < MIN_LINE_ROWS) {
    const n = rows.length;
    const empty: TableCell = { text: " ", fontSize: 8, margin: [2, 8, 2, 8] };
    rows.push([
      { text: String(n), fontSize: 8, alignment: "center", margin: [2, 8, 2, 8], color: MUTED },
      empty,
      empty,
      empty,
      empty,
      empty,
      empty,
      empty,
      empty,
      empty,
      empty,
    ]);
  }

  return {
    table: {
      headerRows: 1,
      dontBreakRows: true,
      widths: [16, "*", 30, 30, 40, 38, 48, 48, 26, 52, 46],
      body: rows,
    },
    layout: {
      hLineWidth: () => 0.7,
      vLineWidth: () => 0.7,
      hLineColor: () => BORDER,
      vLineColor: () => BORDER,
      fillColor: (rowIndex) => (rowIndex === 0 ? NAVY : null),
    },
    margin: [0, 0, 0, 10],
  };
}

function buildDocDefinition(
  quote: Quote,
  options: QuotationRenderOptions & { crm: QuotationParty | null; plantHead: QuotationParty | null },
): TDocumentDefinitions {
  const customerName = quote.lead.companyName || quote.lead.customerName || "Customer";
  const quoteDate = formatDate(quote.createdAt);
  const validUntil = formatDateTime(quote.validUntil);
  const phones = SS_METALS_LETTERHEAD.phones.join(", ");
  const hasLogo = ensureBrandLogoInVfs();

  const tax = quote.taxBreakup as { gstAmount?: string; taxableAmount?: string } | null;
  const gstAmount = tax?.gstAmount ?? null;
  const gstValue =
    gstAmount != null && gstAmount !== "" ? `₹ ${formatInr(gstAmount)}` : "—";

  const advanceRaw = quote.lead.advancePayment?.toString() ?? "0";
  const advanceAmount = Number(advanceRaw);
  const hasAdvance = Number.isFinite(advanceAmount) && advanceAmount > 0;
  const totalEstimate = Number(quote.total);
  const finalAfterAdvance =
    hasAdvance && Number.isFinite(totalEstimate)
      ? Math.max(0, totalEstimate - advanceAmount)
      : null;

  const letterheadLeft: Content = hasLogo
    ? { image: LOGO_VFS_NAME, width: 52, height: 52 }
    : {
        table: {
          widths: [52],
          body: [
            [
              {
                text: "SS",
                alignment: "center",
                fillColor: NAVY,
                color: "#d4a017",
                bold: true,
                fontSize: 16,
                margin: [0, 14, 0, 14],
                border: [false, false, false, false],
              },
            ],
          ],
        },
        layout: "noBorders",
      };

  const totalsBody: TableCell[][] = [
    [
      { text: "Subtotal", color: MUTED, fontSize: 9, margin: [8, 5, 8, 5] },
      { text: `₹ ${formatInr(quote.subtotal)}`, alignment: "right", fontSize: 9, margin: [8, 5, 8, 5] },
    ],
    [
      { text: "Freight", color: MUTED, fontSize: 9, margin: [8, 5, 8, 5] },
      {
        text: `₹ ${formatInr(quote.freightAmount)}`,
        alignment: "right",
        fontSize: 9,
        margin: [8, 5, 8, 5],
      },
    ],
    [
      { text: "Loading", color: MUTED, fontSize: 9, margin: [8, 5, 8, 5] },
      {
        text: `₹ ${formatInr(quote.loadingCharges)}`,
        alignment: "right",
        fontSize: 9,
        margin: [8, 5, 8, 5],
      },
    ],
    [
      { text: "GST", color: MUTED, fontSize: 9, margin: [8, 5, 8, 5] },
      { text: gstValue, alignment: "right", fontSize: 9, margin: [8, 5, 8, 5] },
    ],
    [
      {
        text: "Total Estimate Value",
        fillColor: NAVY,
        color: "#ffffff",
        bold: true,
        fontSize: 10,
        margin: [8, 6, 8, 6],
      },
      {
        text: `₹ ${formatInr(quote.total)}`,
        fillColor: NAVY,
        color: "#ffffff",
        bold: true,
        alignment: "right",
        fontSize: 10,
        margin: [8, 6, 8, 6],
      },
    ],
  ];

  if (hasAdvance && finalAfterAdvance != null) {
    totalsBody.push(
      [
        { text: "Advance Amount", color: MUTED, fontSize: 9, margin: [8, 5, 8, 5] },
        {
          text: `₹ ${formatInr(advanceRaw)}`,
          alignment: "right",
          fontSize: 9,
          margin: [8, 5, 8, 5],
        },
      ],
      [
        {
          text: "Final Amount",
          fillColor: NAVY_SOFT,
          color: "#ffffff",
          bold: true,
          fontSize: 10,
          margin: [8, 6, 8, 6],
        },
        {
          text: `₹ ${formatInr(finalAfterAdvance.toFixed(2))}`,
          fillColor: NAVY_SOFT,
          color: "#ffffff",
          bold: true,
          alignment: "right",
          fontSize: 10,
          margin: [8, 6, 8, 6],
        },
      ],
    );
  }

  const footnote =
    options.archived && options.sentAt
      ? `Sent to customer on ${formatDateTime(options.sentAt)}${
          options.sentVia ? ` via ${options.sentVia.replaceAll("_", " ")}` : ""
        }. This copy is stored on the lead for your records.`
      : "Computer-generated SS METALS quotation.";

  const termsBody: TableCell[][] = [
    [
      {
        text: "Terms & Conditions",
        fillColor: NAVY,
        color: "#ffffff",
        bold: true,
        fontSize: 9,
        margin: [8, 6, 8, 6],
        border: [false, false, false, false],
      },
    ],
    [
      {
        ol: STANDARD_QUOTATION_TERMS.map((term) => ({
          text: term,
          fontSize: 8,
          color: "#2a3a4d",
          margin: [0, 0, 0, 4],
        })),
        margin: [8, 8, 8, 4],
        border: [false, false, false, false],
      },
    ],
  ];

  if (quote.notes) {
    termsBody.push([
      {
        text: [{ text: "Notes: ", bold: true }, { text: quote.notes }],
        fontSize: 8,
        color: MUTED,
        margin: [8, 0, 8, 8],
        border: [false, false, false, false],
      },
    ]);
  }

  return {
    pageSize: "A4",
    pageOrientation: "portrait",
    pageMargins: [28, 28, 28, 36],
    defaultStyle: {
      font: activeFontFamily,
      fontSize: 9,
      color: TEXT,
    },
    footer: (currentPage, pageCount) => ({
      columns: [
        {
          text: footnote,
          fontSize: 7.5,
          color: "#667085",
          margin: [28, 0, 0, 0],
        },
        {
          text: `Page ${currentPage} of ${pageCount}`,
          alignment: "right",
          fontSize: 7.5,
          color: "#667085",
          margin: [0, 0, 28, 0],
        },
      ],
    }),
    content: [
      {
        columns: [
          { width: 56, stack: [letterheadLeft] },
          {
            width: "*",
            alignment: "center",
            stack: [
              {
                text: SS_METALS_LETTERHEAD.documentTitle,
                bold: true,
                fontSize: 11,
                color: NAVY,
                decoration: "underline",
                margin: [0, 0, 0, 2],
              },
              {
                text: SS_METALS_LETTERHEAD.companyName,
                bold: true,
                fontSize: 20,
                color: NAVY,
                characterSpacing: 1,
                margin: [0, 0, 0, 2],
              },
              {
                text: SS_METALS_LETTERHEAD.addressLine,
                fontSize: 8.5,
                bold: true,
                color: "#243447",
              },
              {
                text: `Tel. ${phones}`,
                fontSize: 8,
                color: MUTED,
                margin: [0, 2, 0, 0],
              },
              {
                text: SS_METALS_LETTERHEAD.email,
                fontSize: 8,
                color: MUTED,
              },
            ],
          },
          {
            width: 110,
            alignment: "right",
            stack: [
              {
                table: {
                  widths: ["*"],
                  body: [
                    [
                      {
                        stack: [
                          {
                            text: SS_METALS_LETTERHEAD.msmeLabel,
                            bold: true,
                            fontSize: 9,
                            color: NAVY,
                            alignment: "center",
                          },
                          {
                            text: SS_METALS_LETTERHEAD.msmeSubtitle,
                            fontSize: 6,
                            bold: true,
                            color: NAVY,
                            alignment: "center",
                            margin: [0, 2, 0, 0],
                          },
                        ],
                        margin: [4, 4, 4, 4],
                      },
                    ],
                  ],
                },
                layout: {
                  hLineWidth: () => 1.2,
                  vLineWidth: () => 1.2,
                  hLineColor: () => NAVY,
                  vLineColor: () => NAVY,
                },
                margin: [0, 0, 0, 6],
              },
              {
                text: quote.quotationNumber,
                bold: true,
                fontSize: 9,
                color: NAVY_SOFT,
              },
              {
                text: `Version ${quote.version}`,
                fontSize: 8,
                color: MUTED,
                margin: [0, 1, 0, 0],
              },
            ],
          },
        ],
        columnGap: 10,
        margin: [0, 0, 0, 8],
      },
      {
        canvas: [{ type: "line", x1: 0, y1: 0, x2: 539, y2: 0, lineWidth: 2.5, lineColor: NAVY }],
        margin: [0, 0, 0, 10],
      },
      {
        columns: [
          {
            width: "*",
            stack: [
              cardBlock("Ship To", [
                kvRow("Customer Name", textCell(customerName, { bold: true })),
                kvRow("Phone", textCell(quote.lead.phone?.trim() || "—")),
                kvRow("Email", textCell(quote.lead.email?.trim() || "—")),
                kvRow("GST No", textCell(quote.lead.gstin?.trim() || "N/A")),
                kvRow("Address", textCell(quote.lead.address?.trim() || "—")),
              ]),
            ],
          },
          {
            width: "*",
            stack: [
              cardBlock("Quotation Details", [
                kvRow("CRM", partyStack(options.crm) as TableCell),
                kvRow("Plant Head", partyStack(options.plantHead) as TableCell),
                kvRow("Date", textCell(quoteDate)),
                kvRow("Valid Until", textCell(validUntil, { bold: true, color: NAVY }), true),
              ]),
            ],
          },
        ],
        columnGap: 10,
        margin: [0, 0, 0, 10],
      },
      buildItemsTable(quote),
      {
        columns: [
          {
            width: "*",
            stack: [
              {
                table: {
                  widths: ["*"],
                  body: termsBody,
                },
                layout: {
                  hLineWidth: () => 1,
                  vLineWidth: () => 1,
                  hLineColor: () => BORDER,
                  vLineColor: () => BORDER,
                },
              },
            ],
          },
          {
            width: 200,
            unbreakable: true,
            table: {
              widths: ["*", 80],
              body: totalsBody,
            },
            layout: {
              hLineWidth: () => 0.7,
              vLineWidth: () => 0.7,
              hLineColor: () => BORDER,
              vLineColor: () => BORDER,
            },
          },
        ],
        columnGap: 10,
        margin: [0, 0, 0, 18],
      },
      {
        unbreakable: true,
        columns: [
          { width: "*", stack: signatureStack("Buyer's Representative") },
          { width: "*", stack: signatureStack("Signature") },
          { width: "*", stack: signatureStack("Booking Representative") },
        ],
        columnGap: 16,
      },
    ],
  };
}

function signatureStack(label: string): Content[] {
  return [
    { text: " ", margin: [0, 28, 0, 0] },
    {
      canvas: [
        { type: "line", x1: 10, y1: 0, x2: 150, y2: 0, lineWidth: 1, lineColor: "#7f90a3" },
      ],
    },
    {
      text: label,
      alignment: "center",
      bold: true,
      fontSize: 8.5,
      color: NAVY_SOFT,
      margin: [0, 6, 0, 0],
    },
  ];
}

/** Resolve parties and render quotation PDF via pdfmake (no Chromium). */
export async function buildQuotationPdfBuffer(
  quote: Quote,
  options?: QuotationRenderOptions,
): Promise<Buffer> {
  ensureFonts();

  const crm =
    options?.crm ??
    (options?.crmUserId ? await resolveCrmPartyForUserId(options.crmUserId) : null) ??
    resolveCrmParty(quote.createdBy);
  const plantHead =
    options?.plantHead !== undefined
      ? options.plantHead
      : await resolvePlantHeadParty(quote.plantId);

  const docDefinition = buildDocDefinition(quote, {
    ...options,
    crm,
    plantHead,
  });

  try {
    const buffer = await pdfMake.createPdf(docDefinition).getBuffer();
    const pdf = Buffer.from(buffer);
    if (!pdf.length || pdf.subarray(0, 4).toString() !== "%PDF") {
      throw new Error("pdfmake returned an empty or invalid PDF buffer");
    }
    return pdf;
  } catch (error) {
    console.error("[quotation-pdfmake] render failed", error);
    throw new AppError(
      500,
      "PDF_RENDER_FAILED",
      "Could not generate the quotation PDF. Please try again.",
    );
  }
}
