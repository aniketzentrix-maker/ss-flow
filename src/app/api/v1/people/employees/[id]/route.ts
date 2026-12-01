import { updateEmployee } from "@/lib/commands";
import { assertSameOrigin, idempotencyKey, jsonData, jsonError, readJson } from "@/lib/api";
import { requirePermission } from "@/lib/access";
import { updateEmployeeSchema } from "@/lib/schemas";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const session = await requirePermission("employee.manage");
    const { id } = await context.params;
    const body = await readJson(request, updateEmployeeSchema);
    const patch: Parameters<typeof updateEmployee>[2] = {
      ...body,
      shiftId: body.shiftId || undefined,
      password: body.password || undefined,
      permissionCodes: body.permissionCodes,
    };
    if (Object.prototype.hasOwnProperty.call(body, "phone")) {
      patch.phone = body.phone?.trim() || "";
    } else {
      delete patch.phone;
    }
    return jsonData(await updateEmployee(session, id, patch, idempotencyKey(request)));
  } catch (error) {
    return jsonError(error);
  }
}
