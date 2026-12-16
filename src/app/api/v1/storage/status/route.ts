import { requireAnyPermission } from "@/lib/access";
import { assertSameOrigin, jsonData, jsonError } from "@/lib/api";
import { storageStatus } from "@/lib/storage/storage-service";

export const runtime = "nodejs";

/** Health check for R2 configuration (no secrets returned). */
export async function GET(request: Request) {
  try {
    assertSameOrigin(request);
    await requireAnyPermission("lead.manage", "lead.view");
    return jsonData(storageStatus());
  } catch (error) {
    return jsonError(error);
  }
}
