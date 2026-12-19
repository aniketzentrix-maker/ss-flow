import PDFDocument from "pdfkit";
import { Prisma } from "@prisma/client";
import { formatDate, formatQty } from "@/lib/format";
import { SS_METALS_LETTERHEAD as company } from "@/modules/leads/quotations/company-letterhead";

type DocumentOrder = Prisma.PurchaseOrderGetPayload<{
  include: { supplier: true; plant: true; items: true };
}>;

export function purchaseAmounts(items: Pick<DocumentOrder["items"][number], "qty" | "rate" | "taxPct">[]) {
  let subtotal = new Prisma.Decimal(0);
  let tax = new Prisma.Decimal(0);
  const amounts = items.map(item => {
    const amount = item.qty.mul(item.rate).toDecimalPlaces(2);
    subtotal = subtotal.add(amount);
    tax = tax.add(amount.mul(item.taxPct).div(100).toDecimalPlaces(2));
    return amount;
  });
  return { amounts, subtotal, tax, total: subtotal.add(tax) };
}

export async function purchasePdf(order: DocumentOrder) {
  const doc = new PDFDocument({ size: "A4", margin: 36, info: { Title: order.number, Author: company.companyName } });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", chunk => chunks.push(chunk));
    doc.once("error", reject);
    doc.once("end", () => resolve(Buffer.concat(chunks)));
  });
  const navy = "#143252";
  const muted = "#52687d";
  const left = 36;
  const width = 523;
  let page = 0;
  let y = 0;
  function header() {
    if (page++) doc.addPage();
    doc.rect(left, 34, width, 52).fill(navy);
    doc.fillColor("white").font("Helvetica-Bold").fontSize(16).text(company.companyName, 48, 44);
    doc.fontSize(10).text("PURCHASE ORDER   /   " + order.number, 48, 66);
    doc.text(order.status.replaceAll("_", " ").toUpperCase(), 360, 45, { width: 185, align: "right" });
    doc.font("Helvetica").fontSize(9).text("Page " + page, 360, 66, { width: 185, align: "right" });
    doc.fillColor(muted).text(company.addressLine + "   |   " + company.email + "   |   " + company.phones.join(", "), left, 96);
    y = 120;
  }
  function paragraph(text: string, bold = false) {
    if (!text) return;
    if (y > 765) header();
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fillColor(bold ? navy : muted).fontSize(bold ? 11 : 10);
    doc.text(text, left, y, { width, lineGap: 2 });
    y = doc.y + 5;
  }
  header();
  paragraph("Supplier    " + order.supplier.name + "  (" + order.supplier.code + ")", true);
  paragraph([order.supplier.contact, order.supplier.phone, order.supplier.email].filter(Boolean).join("    |    "));
  paragraph("Buyer    " + order.plant.name + "    /    Ordered    " + formatDate(order.createdAt)
    + "    /    Delivery    " + (order.expectedDate ? formatDate(order.expectedDate) : "To be confirmed"));
  const totals = purchaseAmounts(order.items);
  const widths = [202, 82, 80, 56, 103];
  function row(cells: string[], heading = false) {
    doc.font(heading ? "Helvetica-Bold" : "Helvetica").fontSize(9);
    const height = Math.max(28, ...cells.map((cell, i) => doc.heightOfString(cell, { width: widths[i] - 14 }) + 16));
    if (y + height > 790 && !heading) {
      header();
      tableHead();
      doc.font("Helvetica").fontSize(9);
    }
    doc.rect(left, y, width, height).fill(heading ? navy : "#f2f6fa");
    let x = left;
    cells.forEach((cell, i) => {
      doc.fillColor(heading ? "white" : navy).text(cell, x + 7, y + 8, {
        width: widths[i] - 14, align: i ? "right" : "left",
      });
      x += widths[i];
    });
    y += height + 2;
  }
  function tableHead() {
    row(["Material / specifications", "Quantity", "Unit rate", "Tax", "Excl. tax"], true);
  }
  y += 8;
  tableHead();
  order.items.forEach((item, index) => {
    const specs = [item.grade, item.finish, ...(["thickness", "width", "length", "diameter"] as const)
      .map(k => item[k] && k + " " + item[k] + " mm")].filter(Boolean).join(" / ");
    row([[item.description, specs].filter(Boolean).join("\n"), formatQty(item.qty, item.uom),
      item.rate.toFixed(2), item.taxPct + "%", totals.amounts[index].toFixed(2)]);
  });
  if (y > 718) header();
  y += 10;
  paragraph("Subtotal    " + totals.subtotal.toFixed(2) + "     /     Tax    " + totals.tax.toFixed(2));
  paragraph("Total including tax    " + order.currency + " " + totals.total.toFixed(2), true);
  if (order.paymentTerms) paragraph("Payment terms    " + order.paymentTerms);
  if (order.deliveryTerms) paragraph("Delivery terms    " + order.deliveryTerms);
  if (order.notes) paragraph("Notes    " + order.notes);
  doc.end();
  return done;
}
