import { assertSameOrigin, idempotencyKey, jsonData, jsonError, readJson } from "@/lib/api";
import { requirePermission } from "@/lib/access";
import { recurringScheduleToggleSchema, toggleRecurringInvoiceSchedule } from "@/modules/inventory-commercial/commands";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const session = await requirePermission("sales.manage");
    const { id } = await ctx.params;
    const body = await readJson(request, recurringScheduleToggleSchema);
    return jsonData(await toggleRecurringInvoiceSchedule(session, id, body.active, idempotencyKey(request)));
  } catch (error) { return jsonError(error); }
}
