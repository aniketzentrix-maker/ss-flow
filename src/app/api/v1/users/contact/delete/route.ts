import { z } from "zod";
import { action } from "@/lib/action";
import { AppError } from "@/lib/errors";
import { audit, runCommand } from "@/lib/inventory/post";

const schema = z.object({
  id: z.string().uuid(),
  role: z.enum(["supplier", "customer"]),
});

export const POST = action("user.manage", schema, (session, { id, role }, key) =>
  runCommand({
    userId: session.userId, route: "directory.contact.delete", key,
    run: async tx => {
      const where = {
        id, plantId: { in: session.plantIds }, isDemo: false, directoryDeletedAt: null,
        OR: [{ portalUser: null }, { portalUser: { deletedAt: { not: null } } }],
      };
      const data = { directoryDeletedAt: new Date() };
      const result = role === "supplier"
        ? await tx.supplier.updateMany({ where: { ...where, archivedAt: null }, data })
        : await tx.customer.updateMany({ where, data });
      if (!result.count) throw new AppError(404, "NOT_FOUND", "Contact unavailable. Refresh the directory.");
      await audit(tx, {
        userId: session.userId, action: "directory.contact.delete", resource: role, resourceId: id,
      });
      return { id };
    },
  }),
);
