import { action } from "@/lib/action";
import { jsonData, jsonError } from "@/lib/api";
import { requirePermission } from "@/lib/access";
import { createMeeting } from "@/modules/meetings/commands";
import { listMeetings } from "@/modules/meetings/queries";
import { createMeetingSchema } from "@/lib/schemas";

export async function GET() {
  try {
    const session = await requirePermission("dashboard.view");
    return jsonData(await listMeetings(session.plantIds));
  } catch (error) {
    return jsonError(error);
  }
}

export const POST = action("dashboard.view", createMeetingSchema, (session, body) => createMeeting(session, body));
