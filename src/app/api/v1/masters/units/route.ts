import { action } from "@/lib/action";
import { requirePermission } from "@/lib/access";
import { jsonData, jsonError } from "@/lib/api";
import { createUnitMaster, listUnitMasters, unitMasterCreateSchema } from "@/modules/masters/units";

export async function GET(request: Request) {
  try {
    await requirePermission("plant.manage");
    const { searchParams } = new URL(request.url);
    const q = searchParams.get("q") ?? undefined;
    const activeOnly = searchParams.get("active") === "true";
    return jsonData(await listUnitMasters({ q, activeOnly }));
  } catch (error) {
    return jsonError(error);
  }
}

export const POST = action("plant.manage", unitMasterCreateSchema, (session, body) =>
  createUnitMaster(session, body),
);
