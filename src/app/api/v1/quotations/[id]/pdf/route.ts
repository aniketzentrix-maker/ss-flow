import { NextResponse } from "next/server";
import { requirePermission, plantIdsForSession } from "@/lib/access";
import { jsonError } from "@/lib/api";
import { quotationDetail } from "@/modules/leads/quotations/queries";
import {
  buildQuotationDocumentHtml,
  quotationDocumentFilename,
} from "@/modules/leads/quotations/pdf-html";
import { renderHtmlToPdf } from "@/modules/leads/quotations/html-to-pdf";
import { AppError } from "@/lib/errors";

export const runtime = "nodejs";
export const maxDuration = 60;

const ARCHIVED_STATUSES = new Set(["SENT", "ACCEPTED", "EXPIRED", "SUPERSEDED"]);

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const session = await requirePermission("lead.view");
    const { id } = await ctx.params;
    const plantIds = await plantIdsForSession(session);
    const quote = await quotationDetail(id, plantIds);
    if (!quote) throw new AppError(404, "NOT_FOUND", "Quotation not found.");

    const { searchParams } = new URL(request.url);
    const download = searchParams.get("download") === "1";
    const filename = quotationDocumentFilename(quote.quotationNumber, quote.version);

    const archived = ARCHIVED_STATUSES.has(quote.status.toUpperCase());
    // Always render from live quote + current CRM/Plant Head phones so contact
    // updates show immediately. Archived quotes keep the creator as CRM identity.
    const crmUserId = archived
      ? (quote.createdBy?.id ?? session.userId)
      : session.userId;

    const html = await buildQuotationDocumentHtml(quote, {
      archived,
      sentAt: quote.sentAt ?? undefined,
      sentVia: quote.sentVia,
      crmUserId,
    });

    const pdf = await renderHtmlToPdf(html);

    return new NextResponse(new Uint8Array(pdf), {
      status: 200,
      headers: {
        "content-type": "application/pdf",
        "cache-control": "no-store",
        "content-disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`,
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
