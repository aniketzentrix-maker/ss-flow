import { requirePermission } from "@/lib/access";
import { jsonData, jsonError } from "@/lib/api";
import { loadLeadQueue } from "@/modules/leads/work-queue";

export async function GET() {
  try {
    const session = await requirePermission("lead.view");
    const response = jsonData(await loadLeadQueue(session, false, 3));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return jsonError(error);
  }
}
