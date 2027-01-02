import { z } from "zod";
import { requireUser } from "@/lib/access";
import { assertSameOrigin, idempotencyKey, jsonData, jsonError, readJson } from "@/lib/api";
import { announcementEmployees, announcementInbox, hideAnnouncement, sendAnnouncement, sendAnnouncementSchema } from "@/modules/announcements/service";

export async function GET(request: Request) {
  try {
    const session = await requireUser();
    const employees = new URL(request.url).searchParams.get("employees") === "1";
    const response = jsonData(employees ? await announcementEmployees(session) : await announcementInbox(session));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await requireUser();
    return jsonData(await sendAnnouncement(session, await readJson(request, sendAnnouncementSchema), idempotencyKey(request)), 201);
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await requireUser();
    const { id } = await readJson(request, z.object({ id: z.uuid() }));
    return jsonData(await hideAnnouncement(session, id));
  } catch (error) {
    return jsonError(error);
  }
}
