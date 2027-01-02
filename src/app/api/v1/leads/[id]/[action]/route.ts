import { assignLead } from "@/modules/leads/commands";
import { leadAssignSchema } from "@/lib/schemas";
import { transferLead } from "@/modules/leads/transfer";
import { requireLeadPermission } from "@/modules/leads/lead-permission";
import { jsonData, jsonError, readJson } from "@/lib/api";
import { changeLeadWork, workSchema } from "@/modules/leads/work";
import { after } from "next/server";
import { deliverMeetingInvite } from "@/modules/leads/meeting-invite";

export const maxDuration = 60;
import { assertSameOrigin, idempotencyKey } from "@/lib/api";
import { requirePermission } from "@/lib/access";
import {
  deliveryDatesSchema,
  leadActivitySchema,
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
  changeLeadStatus,
  deleteLeadItem,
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
  stage: z.enum(["generate", "send", "order"]).optional(),
  updatedAt: z.string().datetime().optional(),
  mode: z.enum(["quotation", "sales_order"]).default("sales_order"),
  validUntil: z.string().optional(),
});

export async function POST(request: Request, ctx: { params: Promise<{ id: string; action: string }> }) {
  try {
    const { id, action } = await ctx.params;
    const key = idempotencyKey(request);

    if (action === "transfer") {
      assertSameOrigin(request);
      const session = await requirePermission("lead.manage");
      const body = await readJson(request, z.object({
        employeeIds: z.array(z.string().uuid()), updatedAt: z.string().datetime(),
      }));
      return jsonData(await transferLead(session, id, body, key));
    }

    if (action === "delete") {
      const session = await requireLeadPermission("lead.manage");
      return jsonData(await softDeleteLead(session, id, key));
    }

    if (action === "status") {
      const session = await requireLeadPermission("lead.manage");
      const body = await readJson(request, leadStatusChangeSchema);
      return jsonData(await changeLeadStatus(session, id, body, key));
    }
    if (action === "assign") {
      const session = await requireLeadPermission("lead.manage");
      const body = await readJson(request, leadAssignSchema);
      return jsonData(await assignLead(session, id, body, key));
    }
    if (action === "verify") {
      const session = await requireLeadPermission("lead.verify");
      const body = await readJson(request, leadVerifySchema);
      return jsonData(await verifyLead(session, id, body, key));
    }
    if (action === "convert") {
      const session = await requireLeadPermission("lead.convert");
      const body = await readJson(request, leadConvertSchema);
      return jsonData(await convertLeadToSalesOrder(session, id, body, key));
    }
    if (action === "dates" || action === "delivery-dates") {
      const session = await requireLeadPermission("lead.manage");
      const body = await readJson(request, deliveryDatesSchema);
      return jsonData(await updateLeadDeliveryDates(session, id, body, key));
    }
    if (action === "header" || action === "update") {
      const session = await requireLeadPermission("lead.manage");
      const body = await readJson(request, leadHeaderUpdateSchema);
      return jsonData(await updateLeadHeader(session, id, body, key));
    }
    if (action === "items-delete") {
      assertSameOrigin(request);
      const session = await requireLeadPermission("lead.manage");
      const body = await readJson(request, z.object({
        itemId: z.string().uuid(), updatedAt: z.string().datetime(), pricingVersion: z.string().min(1),
        reason: z.string().trim().min(1, "Enter a reason for deleting this product.").max(500),
        confirmReset: z.string().optional(),
      }));
      return jsonData(await deleteLeadItem(session, id, body, key));
    }
    if (action === "items") {
      const session = await requireLeadPermission("lead.manage");
      const body = await readJson(request, leadItemsUpdateSchema);
      return jsonData(await updateLeadItems(session, id, body, key));
    }
    if (action === "items-add") {
      const session = await requireLeadPermission("lead.manage");
      const body = await readJson(request, leadItemsAddSchema);
      // Resolve via namespace import so Turbopack picks up newly added named exports after HMR.
      const { addLeadItems: appendLeadItems } = await import("@/modules/leads/commands");
      return jsonData(await appendLeadItems(session, id, body, key));
    }
    if (action === "work") {
      assertSameOrigin(request);
      const session = await requireLeadPermission("lead.manage");
      const result = await changeLeadWork(session, id, await readJson(request, workSchema), key);
      if (result.meetingId) {
        const meetingId = result.meetingId;
        after(async () => {
          try {
            await deliverMeetingInvite(meetingId);
          } catch {
            console.error("Meeting invite delivery failed. A pending invite can be retried.");
          }
        });
      }
      return jsonData(result);
    }
    if (action === "activity") {
      assertSameOrigin(request);
      const session = await requireLeadPermission("lead.manage");
      const body = await readJson(request, leadActivitySchema);
      return jsonData(await addLeadActivityManual(session, id, body, key));
    }
    if (action === "negotiation") {
      const session = await requireLeadPermission("lead.manage");
      const body = await readJson(request, leadNegotiationSchema);
      return jsonData(await updateLeadNegotiation(session, id, body, key));
    }
    if (action === "finalize-success") {
      const session = await requireLeadPermission("lead.manage");
      const body = await readJson(request, finalizeSuccessSchema);
      return jsonData(
        await finalizeSuccessfulLeadDeal(session, id, body.mode, key, {
          stage: body.stage, updatedAt: body.updatedAt, validUntil: body.validUntil,
        }),
      );
    }

    return jsonData(null, 404);
  } catch (error) {
    return jsonError(error);
  }
}
