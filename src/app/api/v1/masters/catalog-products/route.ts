import { createDeskProduct } from "@/modules/masters/product-catalog";
import { action } from "@/lib/action";
import { createProductSchema } from "@/lib/schemas";


export const POST = action("plant.manage", createProductSchema, (session, body, key) =>
  createDeskProduct(session, body, key),
);
