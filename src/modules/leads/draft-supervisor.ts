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

async function resolveSupervisorLoginUserId(
  tx: Tx,
  senior: {
    id: string;
    userId: string | null;
    email: string | null;
    user: { id: string; disabledAt: Date | null; email: string | null } | null;
  },
) {
  if (senior.userId && senior.user && !senior.user.disabledAt) {
    return senior.userId;
  }
  if (senior.userId && !senior.user) {
    const user = await tx.user.findFirst({
      where: { id: senior.userId, disabledAt: null, deletedAt: null },
      select: { id: true },
    });
    if (user) return user.id;
  }
  // Heal common data gap: employee has email but userId was never linked.
  const email = (senior.email || senior.user?.email || "").trim().toLowerCase();
  if (email) {
    const byEmail = await tx.user.findFirst({
      where: { email, disabledAt: null, deletedAt: null },
      select: { id: true },
    });
    if (byEmail) {
      if (!senior.userId) {
        const taken = await tx.employee.findFirst({
          where: { userId: byEmail.id, id: { not: senior.id }, deletedAt: null },
          select: { id: true },
        });
        if (!taken) {
          await tx.employee.update({
            where: { id: senior.id },
            data: { userId: byEmail.id, loginEnabled: true },
          });
        }
      }
      return byEmail.id;
    }
  }
  return null;
}

/**
 * Resolve the senior/reporting manager for a draft owner employee.
 * Walks supervisorId once (direct manager). Optionally falls back to a plant
 * lead.manage user when no supervisor login exists.
 */
export async function resolveDraftEscalationTarget(
  tx: Tx,
  input: {
    plantId: string;
    ownerEmployeeId: string | null;
    ownerUserId: string;
    /** Quotation price approval must not silently pick another manager (e.g. Harish). */
    allowPlantFallback?: boolean;
  },
): Promise<EscalationTarget | null> {
  const allowPlantFallback = input.allowPlantFallback !== false;

  if (input.ownerEmployeeId) {
    const owner = await tx.employee.findFirst({
      where: { id: input.ownerEmployeeId, deletedAt: null },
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
    if (senior) {
      const seniorUserId = await resolveSupervisorLoginUserId(tx, senior);
      const name = senior.user?.name?.trim() || senior.name;
      const email = senior.user?.email?.trim() || senior.email?.trim() || null;

      if (senior.active && seniorUserId) {
        return {
          userId: seniorUserId,
          employeeId: senior.id,
          name,
          email,
          source: "supervisor",
        };
      }

      if (!allowPlantFallback) {
        // Surface the assigned senior even when login/active is wrong — caller explains.
        return {
          userId: seniorUserId,
          employeeId: senior.id,
          name,
          email,
          source: "supervisor",
        };
      }
    }
  }

  if (!allowPlantFallback) return null;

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
