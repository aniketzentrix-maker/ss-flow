import { prisma } from "@/db";
import type { SessionUser } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { runCommand } from "@/lib/inventory/post";
import { addLeadActivity } from "@/modules/leads/record";

function assignedTaskScope(session: SessionUser, id: string) {
  return {
    id,
    ownerId: session.userId,
    plantId: { in: session.plantIds.slice(0, 1) },
    lead: { is: { deletedAt: null } },
  };
}

export function getAssignedLeadTask(session: SessionUser, id: string) {
  return prisma.task.findFirst({
    where: assignedTaskScope(session, id),
    select: {
      id: true, subject: true, status: true, dueDate: true,
      createdBy: { select: { name: true } },
      lead: { select: { leadNumber: true } },
    },
  });
}

export function completeAssignedLeadTask(session: SessionUser, id: string, key: string | null) {
  return runCommand({
    userId: session.userId,
    route: "task.assigned.complete." + id,
    key,
    run: async tx => {
      const [task] = await tx.task.updateManyAndReturn({
        where: { ...assignedTaskScope(session, id), status: { not: "completed" } },
        data: { status: "completed" },
        select: { leadId: true, subject: true },
      });
      if (!task?.leadId) throw new AppError(404, "NOT_FOUND", "Open assigned task not found.");
      await addLeadActivity(tx, {
        leadId: task.leadId, userId: session.userId, activityType: "task_completed", description: task.subject,
      });
      return { id };
    },
  });
}
