import { action } from "@/lib/action";
import { createInvoiceFromDispatchedOrder, invoiceSchema } from "@/modules/inventory-commercial/commands";

export const POST = action("sales.manage", invoiceSchema, createInvoiceFromDispatchedOrder);
