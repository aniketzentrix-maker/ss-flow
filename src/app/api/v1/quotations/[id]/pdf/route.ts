import { NextResponse } from "next/server";
import { requirePermission, plantIdsForSession } from "@/lib/access";
import { jsonError } from "@/lib/api";
import { quotationDetail } from "@/modules/leads/quotations/queries";
import { quotationDocumentFilename } from "@/modules/leads/quotations/pdf-html";
import { AppError } from "@/lib/errors";

export const runtime = "nodejs";
export const maxDuration = 30;

const ARCHIVED_STATUSES = new Set(["SENT", "ACCEPTED", "EXPIRED", "SUPERSEDED"]);

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    // Auth first — must not depend on pdfmake loading.
    const session = await requirePermission("lead.view");
    const { id } = await ctx.params;
    const plantIds = await plantIdsForSession(session);
    const quote = await quotationDetail(id, plantIds);
    if (!quote) throw new AppError(404, "NOT_FOUND", "Quotation not found.");

    const { searchParams } = new URL(request.url);
    const download = searchParams.get("download") === "1";
    const filename = quotationDocumentFilename(quote.quotationNumber, quote.version);

    const archived = ARCHIVED_STATUSES.has(quote.status.toUpperCase());
    const crmUserId = archived
      ? (quote.createdBy?.id ?? session.userId)
      : session.userId;

    // Dynamic import so a pdfmake load failure still returns JSON instead of an empty 500.
    const { buildQuotationPdfBuffer } = await import("@/modules/leads/quotations/quotation-pdfmake");
    const pdf = await buildQuotationPdfBuffer(quote, {
      archived,
      sentAt: quote.sentAt ?? undefined,
      sentVia: quote.sentVia,
      crmUserId,
    });

    return new NextResponse(Buffer.from(pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Cache-Control": "no-store",
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`,
      },
    });
  } catch (error) {
    console.error("[quotations/pdf] failed", error);
    return jsonError(error);
  }
}
