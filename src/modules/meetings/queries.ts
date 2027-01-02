import { prisma } from "@/db";

export async function listMeetings(plantIds: string[]) {
  return prisma.meeting.findMany({
    where: { plantId: { in: plantIds }, cancelledAt: null },
    include: { host: { select: { id: true, name: true, email: true } } },
    orderBy: { startsAt: "desc" },
  });
}
