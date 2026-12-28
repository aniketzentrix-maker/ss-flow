import { action } from "@/lib/action";
import { jsonData, jsonError } from "@/lib/api";
import { requirePermission } from "@/lib/access";
import { createTask } from "@/modules/tasks/commands";
import { listTasks } from "@/modules/tasks/queries";
import { createTaskSchema } from "@/lib/schemas";

export async function GET() {
  try {
    const session = await requirePermission("dashboard.view");
    return jsonData(await listTasks(session.plantIds));
  } catch (error) {
    return jsonError(error);
  }
}

export const POST = action("dashboard.view", createTaskSchema, (session, body) => createTask(session, body));
