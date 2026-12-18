import { action } from "@/lib/action";
import { createProductSchema } from "@/lib/schemas";
import { updateDeskProduct } from "@/modules/masters/product-catalog";


export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const handler = action("plant.manage", createProductSchema, (session, body, key) =>
    updateDeskProduct(session, id, body, key),
  );
  return handler(request);
}
