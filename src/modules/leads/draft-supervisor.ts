import type { Prisma } from "@prisma/client";
import { usersWithPermission } from "@/lib/inventory/post";

type Tx = Prisma.TransactionClient;

export type EscalationTarget = {
  userId: string | null;
  employeeId: string | null;
  name: string;
  email: string | null;
  source: "supervisor" | "plant_fallback";
};

/**
 * Resolve the senior/reporting manager for a draft owner employee.
 * Walks supervisorId once (direct manager). If missing/inactive/no login user,
 * falls back to first plant lead.manage user (excluding the owner).
 */
export async function resolveDraftEscalationTarget(
  tx: Tx,
  input: {
    plantId: string;
    ownerEmployeeId: string | null;
    ownerUserId: string;
  },
): Promise<EscalationTarget | null> {
  if (input.ownerEmployeeId) {
    const owner = await tx.employee.findFirst({
      where: { id: input.ownerEmployeeId, plantId: input.plantId },
      select: {
        id: true,
        supervisorId: true,
        supervisor: {
          select: {
            id: true,
            name: true,
            email: true,
            active: true,
            userId: true,
            user: { select: { id: true, email: true, name: true, disabledAt: true } },
          },
        },
      },
    });

    const senior = owner?.supervisor;
    if (senior?.active) {
      const seniorUserId =
        senior.userId && !senior.user?.disabledAt ? senior.userId : null;
      if (seniorUserId) {
        return {
          userId: seniorUserId,
          employeeId: senior.id,
          name: senior.user?.name?.trim() || senior.name,
          email: senior.user?.email?.trim() || senior.email?.trim() || null,
          source: "supervisor",
        };
      }
      // Supervisor row exists but has no usable login — fall through to plant managers.
    }
  }

  const managerIds = await usersWithPermission(tx, input.plantId, "lead.manage");
  const fallbackIds = managerIds.filter((id) => id !== input.ownerUserId);
  if (!fallbackIds.length) return null;

  const fallbackUser = await tx.user.findFirst({
    where: { id: { in: fallbackIds }, disabledAt: null },
    select: {
      id: true,
      name: true,
      email: true,
      employee: {
        select: { id: true, plantId: true, active: true },
      },
    },
    orderBy: { name: "asc" },
  });
  if (!fallbackUser) return null;

  const employeeOk =
    fallbackUser.employee?.active && fallbackUser.employee.plantId === input.plantId
      ? fallbackUser.employee.id
      : null;

  return {
    userId: fallbackUser.id,
    employeeId: employeeOk,
    name: fallbackUser.name,
    email: fallbackUser.email?.trim() || null,
    source: "plant_fallback",
  };
}
