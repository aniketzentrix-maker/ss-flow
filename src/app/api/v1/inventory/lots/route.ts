import { actionAny } from "@/lib/action";
import { access, postLotCommand } from "@/modules/production/lot-flow";
import { lotCommand } from "@/modules/production/lot-schema";

export const POST = actionAny(Object.values(access),lotCommand,postLotCommand);
