import { z } from "zod";
import { requireLeadPermission } from "@/modules/leads/lead-permission";
import { jsonData, jsonError, idempotencyKey, readJson } from "@/lib/api";
import { requireAnyPermission } from "@/lib/access";
import { quotationSendSchema } from "@/lib/schemas";
import {
  approveQuotation,
  updatePendingOfferRates,
  requestQuotationPricingApproval,
  reviseQuotation,
  sendQuotation,
} from "@/modules/leads/quotations/commands";

export async function POST(request: Request, ctx: { params: Promise<{ id: string; action: string }> }) {
  try {
    const { id, action } = await ctx.params;
    const key = idempotencyKey(request);

    if (action === "send") {
      const session = await requireLeadPermission("lead.manage");
      const body = await readJson(request, quotationSendSchema);
      return jsonData(await sendQuotation(session, id, body, key));
    }
    if (action === "revise") {
      const session = await requireLeadPermission("lead.manage");
      return jsonData(await reviseQuotation(session, id, key));
    }
    if (action === "request-approval") {
      const session = await requireLeadPermission("lead.manage");
      const input = await readJson(request, z.object({ updatedAt: z.string().datetime() }));
      return jsonData(await requestQuotationPricingApproval(session, id, key, input.updatedAt));
    }
    if (action === "review-rates") {
      const session = await requireAnyPermission("quotation.approve", "lead.manage");
      const input = await readJson(request, z.strictObject({
        updatedAt: z.string().datetime(),
        items: z.array(z.strictObject({ id: z.string().uuid(), rate: z.string().trim() })).min(1),
      }));
      return jsonData(await updatePendingOfferRates(session, id, input, key));
    }
    if (action === "approve") {
      const session = await requireAnyPermission("quotation.approve", "lead.manage");
      const input = await readJson(request, z.object({ updatedAt: z.string().datetime() }));
      return jsonData(await approveQuotation(session, id, key, input.updatedAt));
    }

    return jsonData(null, 404);
  } catch (error) {
    return jsonError(error);
  }
}
