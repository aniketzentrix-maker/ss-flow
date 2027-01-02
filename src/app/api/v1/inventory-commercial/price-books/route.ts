import { action } from "@/lib/action";
import { createPriceBook, priceBookSchema } from "@/modules/inventory-commercial/commands";

export const POST = action("sales.manage", priceBookSchema, createPriceBook);
