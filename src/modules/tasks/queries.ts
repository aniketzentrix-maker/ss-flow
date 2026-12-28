import { prisma } from "@/db";

export async function listTasks(plantIds: string[]) {
  return prisma.task.findMany({
    where: { plantId: { in: plantIds } },
    include: { owner: { select: { id: true, name: true, email: true } } },
    orderBy: [{ status: "asc" }, { dueDate: "asc" }, { createdAt: "desc" }],
  });
}
