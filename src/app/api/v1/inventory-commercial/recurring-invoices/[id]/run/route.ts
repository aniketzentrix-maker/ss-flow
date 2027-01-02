import { assertSameOrigin, idempotencyKey, jsonData, jsonError } from "@/lib/api";
import { requirePermission } from "@/lib/access";
import { runRecurringInvoice } from "@/modules/inventory-commercial/commands";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const session = await requirePermission("sales.manage");
    const { id } = await ctx.params;
    return jsonData(await runRecurringInvoice(session, id, idempotencyKey(request)));
  } catch (error) { return jsonError(error); }
}
