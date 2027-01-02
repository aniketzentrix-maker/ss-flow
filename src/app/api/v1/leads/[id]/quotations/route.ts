import { leadScope } from "@/modules/leads/access";
import { AppError } from "@/lib/errors";
import { requireLeadPermission } from "@/modules/leads/lead-permission";
import { jsonData, jsonError, idempotencyKey, readJson } from "@/lib/api";
import { requirePermission, plantIdsForSession } from "@/lib/access";
import { prisma } from "@/db";
import { quotationCreateSchema } from "@/lib/schemas";
import { createQuotationDraft } from "@/modules/leads/quotations/commands";
import {
  sessionCanApproveQuotationPricing,
  sessionSkipsQuotationPricingApproval,
} from "@/modules/leads/quotations/pricing-approval";
import { listLeadQuotations, serializeQuotationSummary } from "@/modules/leads/quotations/queries";

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const session = await requirePermission("lead.view");
    const { id } = await ctx.params;
    const plantIds = await plantIdsForSession(session);
    if (!await prisma.lead.findFirst({ where: { id, ...leadScope(session) }, select: { id: true } })) {
      throw new AppError(404, "NOT_FOUND", "Lead not found.");
    }
    const rows = await listLeadQuotations(id, plantIds);
    const viewerSkipsPricingApproval = sessionSkipsQuotationPricingApproval(session);

    const canApproveCache = new Map<string, boolean>();
    const data = [];
    for (const row of rows) {
      const summary = serializeQuotationSummary(row);
      const cacheKey = [
        row.plantId,
        row.createdBy.id,
        row.approvalRequestedById ?? "",
        row.pendingApproverUserId ?? "",
      ].join(":");
      let viewerCanApprovePricing = canApproveCache.get(cacheKey);
      if (viewerCanApprovePricing === undefined) {
        viewerCanApprovePricing = await sessionCanApproveQuotationPricing(prisma, session, {
          id: row.id,
          plantId: row.plantId,
          createdById: row.createdBy.id,
          approvalRequestedById: row.approvalRequestedById,
          pendingApproverUserId: row.pendingApproverUserId,
        });
        canApproveCache.set(cacheKey, viewerCanApprovePricing);
      }
      data.push({ ...summary, viewerCanApprovePricing, viewerSkipsPricingApproval });
    }

    return jsonData(data);
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireLeadPermission("lead.manage");
    const { id } = await ctx.params;
    const body = await readJson(request, quotationCreateSchema);
    const key = idempotencyKey(request);
    const items = body.items?.map((line) => ({
      ...line,
      pricingBasis: line.pricingBasis,
    }));
    return jsonData(
      await createQuotationDraft(
        session,
        id,
        {
          fromQuotationId: body.fromQuotationId,
          validUntil: body.validUntil,
          paymentTerms: body.paymentTerms,
          deliveryTerms: body.deliveryTerms,
          deliveryTimeDays: body.deliveryTimeDays,
          freightAmount: body.freightAmount,
          loadingCharges: body.loadingCharges,
          gstPercent: body.gstPercent,
          notes: body.notes,
          includesMtc: body.includesMtc,
          thirdPartyInspection: body.thirdPartyInspection,
          ...(items?.length ? { items } : {}),
        },
        key,
      ),
    );
  } catch (error) {
    return jsonError(error);
  }
}
