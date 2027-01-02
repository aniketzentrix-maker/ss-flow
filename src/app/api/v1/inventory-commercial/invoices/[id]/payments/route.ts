import { assertSameOrigin, idempotencyKey, jsonData, jsonError, readJson } from "@/lib/api";
import { requirePermission } from "@/lib/access";
import { paymentSchema, recordInvoicePayment } from "@/modules/inventory-commercial/commands";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const session = await requirePermission("sales.manage");
    const { id } = await ctx.params;
    const body = await readJson(request, paymentSchema);
    return jsonData(await recordInvoicePayment(session, id, body, idempotencyKey(request)));
  } catch (error) { return jsonError(error); }
}
