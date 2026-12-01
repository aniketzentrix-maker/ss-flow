import { jsonData, jsonError, idempotencyKey } from "@/lib/api";
import { requirePermission } from "@/lib/access";
import { discardLeadDraft, getLeadDraft } from "@/modules/leads/draft-commands";

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const session = await requirePermission("lead.manage");
    const { id } = await ctx.params;
    return jsonData(await getLeadDraft(session, id));
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const session = await requirePermission("lead.manage");
    const { id } = await ctx.params;
    return jsonData(await discardLeadDraft(session, id, idempotencyKey(request)));
  } catch (error) {
    return jsonError(error);
  }
}
