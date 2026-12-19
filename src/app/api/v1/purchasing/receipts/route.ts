import { requirePermission } from "@/lib/access";
import { assertSameOrigin, idempotencyKey, jsonData, jsonError, readJson } from "@/lib/api";
import { receiptSchema } from "@/lib/schemas";
import { saveStockIn } from "@/modules/procurement/stock-in";

export async function POST(request: Request) {
  const start = performance.now();
  let saveStart: number | undefined;
  try {
    assertSameOrigin(request);
    const session = await requirePermission("purchase.manage");
    const body = await readJson(request, receiptSchema);
    saveStart = performance.now();
    const result = await saveStockIn(session, body, idempotencyKey(request));
    return timed(jsonData(result));
  } catch (error) {
    return timed(jsonError(error));
  }

  function timed(response: Response) {
    const end = performance.now();
    const timings = ["auth_body;dur=" + ((saveStart ?? end) - start).toFixed(1)];
    if (saveStart !== undefined) timings.push("stock_save;dur=" + (end - saveStart).toFixed(1));
    response.headers.set("Server-Timing", timings.join(", "));
    return response;
  }
}
