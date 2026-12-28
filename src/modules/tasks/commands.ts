import type { SessionUser } from "@/lib/auth/session";
import { primaryPlant } from "@/lib/access";
import { prisma } from "@/db";
import { uuidv7 } from "@/lib/ids";
import { AppError } from "@/lib/errors";
import type { z } from "zod";
import type { createTaskSchema } from "@/lib/schemas";

type CreateTaskInput = z.infer<typeof createTaskSchema>;

export async function createTask(session: SessionUser, input: CreateTaskInput) {
  const plantId = primaryPlant(session);
  const owner = await prisma.user.findFirst({
    where: { id: input.ownerId, deletedAt: null, plantAccess: { some: { plantId } } },
    select: { id: true },
  });
  if (!owner) throw new AppError(400, "INVALID_OWNER", "Choose a user from this plant.");
  return prisma.task.create({
    data: {
      id: uuidv7(),
      plantId,
      ownerId: input.ownerId,
      createdById: session.userId,
      subject: input.subject.trim(),
      dueDate: input.dueDate ? new Date(`${input.dueDate}T00:00:00.000Z`) : null,
      status: input.status,
      priority: input.priority,
      description: input.description?.trim() || null,
    },
  });
}
