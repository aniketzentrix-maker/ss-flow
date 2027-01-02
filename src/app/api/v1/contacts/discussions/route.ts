import { requireUser } from "@/lib/access";
import { assertSameOrigin, idempotencyKey, jsonData, jsonError, readJson } from "@/lib/api";
import {
  personDiscussionSchema,
  recordPersonDiscussion,
} from "@/modules/contacts/service";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const session = await requireUser();
    const input = await readJson(request, personDiscussionSchema);
    return jsonData(await recordPersonDiscussion(session, input, idempotencyKey(request)));
  } catch (error) {
    return jsonError(error);
  }
}
