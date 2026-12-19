import { requirePermission } from "@/lib/access";
import { assertSameOrigin, idempotencyKey, jsonData, jsonError } from "@/lib/api";
import { deleteSalesOrder } from "@/modules/sales/commands";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const session = await requirePermission("sales.cancel");
    const { id } = await context.params;
    return jsonData(await deleteSalesOrder(session, id, idempotencyKey(request)));
  } catch (error) {
    return jsonError(error);
  }
}
