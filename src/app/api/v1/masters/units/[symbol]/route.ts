import { action } from "@/lib/action";
import { unitMasterUpdateSchema, updateUnitMaster } from "@/modules/masters/units";

export async function PATCH(request: Request, context: { params: Promise<{ symbol: string }> }) {
  const { symbol } = await context.params;
  return action("plant.manage", unitMasterUpdateSchema, (session, body) =>
    updateUnitMaster(session, decodeURIComponent(symbol), body),
  )(request);
}
