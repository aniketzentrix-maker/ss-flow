import { z } from "zod";
import { action } from "@/lib/action";
import { AppError } from "@/lib/errors";
import { audit, runCommand } from "@/lib/inventory/post";
import { userUpdateSchema } from "@/lib/schemas";

const schema = userUpdateSchema.pick({ phone: true, addressLine: true }).extend({
  id: z.string().uuid(),
  role: z.enum(["supplier", "customer"]),
  name: z.string().trim().min(2).max(200),
  email: z.string().trim().email().or(z.literal("")),
});

export const POST = action("user.manage", schema, (session, input, key) =>
  runCommand({
    userId: session.userId, route: "directory.contact.update", key,
    run: async tx => {
      const where = {
        id: input.id, plantId: { in: session.plantIds }, isDemo: false, directoryDeletedAt: null,
        OR: [{ portalUser: null }, { portalUser: { deletedAt: { not: null } } }],
      };
      const address = input.addressLine?.trim() || "";
      const email = input.email.toLowerCase();
      const result = input.role === "supplier"
        ? await tx.supplier.updateMany({
            where: { ...where, archivedAt: null },
            data: { name: input.name, phone: input.phone || null, email: email || null, contact: address || null },
          })
        : await tx.customer.updateMany({
            where,
            // An explicitly cleared field must not fall back to the last enquiry.
            data: { name: input.name, phone: input.phone ?? "", email, address },
          });
      if (!result.count) throw new AppError(404, "NOT_FOUND", "Contact unavailable. Refresh the directory.");
      await audit(tx, {
        userId: session.userId, action: "directory.contact.update", resource: input.role, resourceId: input.id,
      });
      return { id: input.id };
    },
  }),
);
