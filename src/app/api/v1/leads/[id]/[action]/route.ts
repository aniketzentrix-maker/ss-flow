import { jsonData, jsonError, readJson } from "@/lib/api";
import { idempotencyKey } from "@/lib/api";
import { requirePermission } from "@/lib/access";
import {
  deliveryDatesSchema,
  leadActivitySchema,
  leadAssignSchema,
  leadConvertSchema,
  leadHeaderUpdateSchema,
  leadItemsAddSchema,
  leadItemsUpdateSchema,
  leadStatusChangeSchema,
  leadVerifySchema,
  leadNegotiationSchema,
} from "@/lib/schemas";
import {
  addLeadActivityManual,
  assignLead,
  changeLeadStatus,
  convertLeadToSalesOrder,
  verifyLead,
  softDeleteLead,
  updateLeadDeliveryDates,
  updateLeadHeader,
  updateLeadItems,
  updateLeadNegotiation,
} from "@/modules/leads/commands";
import { finalizeSuccessfulLeadDeal } from "@/modules/leads/finalize-success";
import { z } from "zod";

const finalizeSuccessSchema = z.object({
  mode: z.enum(["quotation", "sales_order"]).default("sales_order"),
  validUntil: z.string().optional(),
});

export async function POST(request: Request, ctx: { params: Promise<{ id: string; action: string }> }) {
  try {
    const { id, action } = await ctx.params;
    const key = idempotencyKey(request);

    if (action === "delete") {
      const session = await requirePermission("lead.manage");
      return jsonData(await softDeleteLead(session, id, key));
    }

    if (action === "status") {
      const session = await requirePermission("lead.manage");
      const body = await readJson(request, leadStatusChangeSchema);
      return jsonData(await changeLeadStatus(session, id, body, key));
    }
    if (action === "assign") {
      const session = await requirePermission("lead.manage");
      const body = await readJson(request, leadAssignSchema);
      return jsonData(await assignLead(session, id, body, key));
    }
    if (action === "verify") {
      const session = await requirePermission("lead.verify");
      const body = await readJson(request, leadVerifySchema);
      return jsonData(await verifyLead(session, id, body, key));
    }
    if (action === "convert") {
      const session = await requirePermission("lead.convert");
      const body = await readJson(request, leadConvertSchema);
      return jsonData(await convertLeadToSalesOrder(session, id, body, key));
    }
    if (action === "dates" || action === "delivery-dates") {
      const session = await requirePermission("lead.manage");
      const body = await readJson(request, deliveryDatesSchema);
      return jsonData(await updateLeadDeliveryDates(session, id, body, key));
    }
    if (action === "header" || action === "update") {
      const session = await requirePermission("lead.manage");
      const body = await readJson(request, leadHeaderUpdateSchema);
      return jsonData(await updateLeadHeader(session, id, body, key));
    }
    if (action === "items") {
      const session = await requirePermission("lead.manage");
      const body = await readJson(request, leadItemsUpdateSchema);
      return jsonData(await updateLeadItems(session, id, body, key));
    }
    if (action === "items-add") {
      const session = await requirePermission("lead.manage");
      const body = await readJson(request, leadItemsAddSchema);
      // Resolve via namespace import so Turbopack picks up newly added named exports after HMR.
      const { addLeadItems: appendLeadItems } = await import("@/modules/leads/commands");
      return jsonData(await appendLeadItems(session, id, body, key));
    }
    if (action === "activity") {
      const session = await requirePermission("lead.manage");
      const body = await readJson(request, leadActivitySchema);
      return jsonData(await addLeadActivityManual(session, id, body, key));
    }
    if (action === "negotiation") {
      const session = await requirePermission("lead.manage");
      const body = await readJson(request, leadNegotiationSchema);
      return jsonData(await updateLeadNegotiation(session, id, body, key));
    }
    if (action === "finalize-success") {
      const session = await requirePermission("lead.manage");
      const body = await readJson(request, finalizeSuccessSchema);
      return jsonData(
        await finalizeSuccessfulLeadDeal(session, id, body.mode, key, {
          validUntil: body.validUntil,
        }),
      );
    }

    return jsonData(null, 404);
  } catch (error) {
    return jsonError(error);
  }
}
