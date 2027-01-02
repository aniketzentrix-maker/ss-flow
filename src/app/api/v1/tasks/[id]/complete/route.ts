import { z } from "zod";
import { requireUser } from "@/lib/access";
import { assertSameOrigin, idempotencyKey, jsonData, jsonError } from "@/lib/api";
import { AppError } from "@/lib/errors";
import { completeAssignedLeadTask } from "@/modules/tasks/assigned-lead-task";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const session = await requireUser();
    const { id } = await ctx.params;
    if (!z.uuid().safeParse(id).success) throw new AppError(404, "NOT_FOUND", "Task not found.");
    return jsonData(await completeAssignedLeadTask(session, id, idempotencyKey(request)));
  } catch (error) {
    return jsonError(error);
  }
}
