import { requirePermission } from "@/lib/access";
import { assertSameOrigin, idempotencyKey, jsonData, jsonError } from "@/lib/api";
import { deletePurchaseOrder } from "@/modules/procurement/purchase-orders";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const session = await requirePermission("purchase.cancel");
    const { id } = await context.params;
    return jsonData(await deletePurchaseOrder(session, id, idempotencyKey(request)));
  } catch (error) {
    return jsonError(error);
  }
}
