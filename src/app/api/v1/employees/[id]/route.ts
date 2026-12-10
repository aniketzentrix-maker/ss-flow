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
      departmentId: body.departmentId || undefined,
      designationId: body.designationId || undefined,
      designation: body.designation || undefined,
      email: body.email || undefined,
      password: body.password || undefined,
      roleIds: body.roleIds,
      permissionCodes: body.permissionCodes,
      supervisorId: Object.prototype.hasOwnProperty.call(body, "supervisorId")
        ? body.supervisorId || ""
        : undefined,
      reportIds: body.reportIds,
      employmentType: Object.prototype.hasOwnProperty.call(body, "employmentType")
        ? body.employmentType || ""
        : undefined,
      skillLevel: Object.prototype.hasOwnProperty.call(body, "skillLevel")
        ? body.skillLevel || ""
        : undefined,
      employmentStatus: body.employmentStatus || undefined,
    };
    // Preserve stored phone when the client omitted the field (partial updates).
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
