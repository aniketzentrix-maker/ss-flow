import { updatePurchaseOrder } from "@/lib/commands";
import { assertSameOrigin, idempotencyKey, jsonData, jsonError, readJson } from "@/lib/api";
import { requirePermission } from "@/lib/access";
import { purchaseEditSchema } from "@/lib/schemas";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const session = await requirePermission("purchase.manage");
    const { id } = await context.params;
    const body = await readJson(request, purchaseEditSchema);
    return jsonData(await updatePurchaseOrder(session, id, body, idempotencyKey(request)));
  } catch (error) {
    return jsonError(error);
  }
}
