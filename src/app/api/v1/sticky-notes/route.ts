import { requireUser } from "@/lib/access";
import { assertSameOrigin, idempotencyKey, jsonData, jsonError, readJson } from "@/lib/api";
import { changeStickyNote, listStickyNotes, stickyNoteChange } from "@/modules/sticky-notes/service";

export async function GET(request: Request) {
  try {
    const session = await requireUser();
    const rawPage = Number(new URL(request.url).searchParams.get("page"));
    const page = Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1;
    const response = jsonData(await listStickyNotes(session.userId, page));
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
    const input = await readJson(request, stickyNoteChange);
    return jsonData(await changeStickyNote(session.userId, input, idempotencyKey(request)));
  } catch (error) {
    return jsonError(error);
  }
}
