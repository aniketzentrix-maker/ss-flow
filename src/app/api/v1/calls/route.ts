import { action } from "@/lib/action";
import { jsonData, jsonError } from "@/lib/api";
import { requirePermission } from "@/lib/access";
import { createCall } from "@/modules/calls/commands";
import { listCalls } from "@/modules/calls/queries";
import { createCallSchema } from "@/lib/schemas";

export async function GET() {
  try {
    const session = await requirePermission("dashboard.view");
    return jsonData(await listCalls(session.plantIds));
  } catch (error) {
    return jsonError(error);
  }
}

export const POST = action("dashboard.view", createCallSchema, (session, body) => createCall(session, body));
