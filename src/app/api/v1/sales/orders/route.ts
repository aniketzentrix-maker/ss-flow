import { createSalesOrder } from "@/modules/sales/commands";
import { action } from "@/lib/action";
import { salesOrderSchema } from "@/lib/schemas";
import { requireAnyPermission, requirePermission } from "@/lib/access";
import { jsonData, jsonError } from "@/lib/api";
import { listSalesOrders, listSalesOrdersForCustomer } from "@/lib/queries";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const customerId = searchParams.get("customerId")?.trim() || "";

    if (customerId) {
      // Lead desk users need history while creating leads; sales users already have sales.view.
      const session = await requireAnyPermission("sales.view", "lead.manage");
      const orders = await listSalesOrdersForCustomer(session.plantIds, customerId);
      return jsonData(orders);
    }

    const session = await requirePermission("sales.view");
    const orders = await listSalesOrders(session.plantIds);
    return jsonData(orders);
  } catch (error) {
    return jsonError(error);
  }
}

export const POST = action("sales.manage", salesOrderSchema, (session, body, key) =>
  createSalesOrder(session, body, key),
);
