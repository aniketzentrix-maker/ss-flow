import { prisma } from "@/db";

export async function listCalls(plantIds: string[]) {
  return prisma.call.findMany({ where: { plantId: { in: plantIds } }, include: { owner: { select: { id: true, name: true, email: true } } }, orderBy: { startsAt: "desc" } });
}
