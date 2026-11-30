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
    return jsonData(
      await updateEmployee(
        session,
        id,
        {
          ...body,
          shiftId: body.shiftId || undefined,
          departmentId: body.departmentId || undefined,
          designationId: body.designationId || undefined,
          designation: body.designation || undefined,
          email: body.email || undefined,
          phone: body.phone || undefined,
          password: body.password || undefined,
          roleIds: body.roleIds,
          permissionCodes: body.permissionCodes,
          reportIds: body.reportIds,
        },
        idempotencyKey(request),
      ),
    );
  } catch (error) {
    return jsonError(error);
  }
}
