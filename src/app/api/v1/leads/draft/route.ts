import { jsonData, jsonError, idempotencyKey, readJson } from "@/lib/api";
import { requirePermission } from "@/lib/access";
import { leadDraftUpsertSchema } from "@/lib/schemas";
import { upsertLeadDraft } from "@/modules/leads/draft-commands";

export async function POST(request: Request) {
  try {
    const session = await requirePermission("lead.manage");
    const body = await readJson(request, leadDraftUpsertSchema);
    const key = idempotencyKey(request);
    return jsonData(await upsertLeadDraft(session, body, key));
  } catch (error) {
    return jsonError(error);
  }
}
