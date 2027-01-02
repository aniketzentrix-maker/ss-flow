import { requireUser } from "@/lib/access";
import { assertSameOrigin, idempotencyKey, jsonData, jsonError, readJson } from "@/lib/api";
import { changeContact, contactChange, contactDiscussionSchema, contactHistorySchema, contactSources, listContactHistory, listContacts, recordContactDiscussion } from "@/modules/contacts/service";

export async function GET(request: Request) {
  try {
    const session = await requireUser();
    const params = new URL(request.url).searchParams;
    const source = contactSources.find(value => value === params.get("source")) ?? "all";
    const rawPage = Number(params.get("page"));
    const page = Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1;
    const response = jsonData(await listContacts(session, source, page, (params.get("q") ?? "").trim().slice(0, 160)));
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
    const input = await readJson(request, contactChange);
    return jsonData(await changeContact(session.userId, input, idempotencyKey(request)));
  } catch (error) {
    return jsonError(error);
  }
}

export async function PUT(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await requireUser();
    const input = await readJson(request, contactDiscussionSchema);
    return jsonData(await recordContactDiscussion(session, input, idempotencyKey(request)));
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const session = await requireUser();
    const input = await readJson(request, contactHistorySchema);
    const response = jsonData(await listContactHistory(session, input));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return jsonError(error);
  }
}

