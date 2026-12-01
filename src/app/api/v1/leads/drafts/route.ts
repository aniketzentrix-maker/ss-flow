import { jsonData, jsonError } from "@/lib/api";
import { requirePermission } from "@/lib/access";
import { listMyLeadDrafts } from "@/modules/leads/draft-commands";

export async function GET() {
  try {
    const session = await requirePermission("lead.manage");
    return jsonData(await listMyLeadDrafts(session));
  } catch (error) {
    return jsonError(error);
  }
}
