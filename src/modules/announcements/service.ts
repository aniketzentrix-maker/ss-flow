import { z } from "zod";
import { prisma } from "@/db";
import { primaryPlant } from "@/lib/access";
import type { SessionUser } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { when } from "@/lib/format";
import { uuidv7 } from "@/lib/ids";
import { hasPermission } from "@/lib/rbac/authz";
import { audit, runCommand } from "@/lib/inventory/post";

export const sendAnnouncementSchema = z.object({
  title: z.string().trim().min(1).max(100),
  message: z.string().trim().min(1).max(2500),
  employeeIds: z.array(z.uuid()).min(1).max(250),
});

export function canSendAnnouncements(session: SessionUser) {
  return hasPermission(session, "announcement.send");
}

function eligibleEmployees(plantId: string) {
  return {
    plantId, active: true, deletedAt: null, loginEnabled: true,
    user: { is: { disabledAt: null, deletedAt: null, plantAccess: { some: { plantId } } } },
  };
}

function inboxScope(session: SessionUser) {
  return { userId: session.userId, announcement: { plantId: { in: session.plantIds.slice(0, 1) } } };
}

export async function announcementInbox(session: SessionUser) {
  const scope = inboxScope(session);
  const [items, activeCount] = await Promise.all([
    prisma.announcementRecipient.findMany({
      where: scope,
      orderBy: [{ hiddenAt: { sort: "asc", nulls: "first" } }, { announcement: { createdAt: "desc" } }, { announcementId: "desc" }],
      take: 30,
      select: { hiddenAt: true, announcement: { select: {
        id: true, title: true, message: true, createdAt: true, sender: { select: { name: true } },
      } } },
    }),
    prisma.announcementRecipient.count({ where: { ...scope, hiddenAt: null } }),
  ]);
  return {
    canSend: canSendAnnouncements(session) && !!session.plantIds[0],
    activeCount,
    items: items.map(({ announcement, hiddenAt }) => ({
      id: announcement.id, title: announcement.title, message: announcement.message,
      sender: announcement.sender.name, date: when(announcement.createdAt), hidden: !!hiddenAt,
    })),
  };
}

export async function announcementEmployees(session: SessionUser) {
  if (!canSendAnnouncements(session)) throw new AppError(403, "FORBIDDEN", "You do not have permission to send announcements.");
  return prisma.employee.findMany({
    where: eligibleEmployees(primaryPlant(session)),
    select: { id: true, name: true, code: true },
    orderBy: [{ name: "asc" }, { code: "asc" }],
  });
}

export async function sendAnnouncement(session: SessionUser, input: z.infer<typeof sendAnnouncementSchema>, key: string | null) {
  if (!canSendAnnouncements(session)) throw new AppError(403, "FORBIDDEN", "You do not have permission to send announcements.");
  const plantId = primaryPlant(session);
  const ids = [...new Set(input.employeeIds)];
  return runCommand({
    userId: session.userId, route: "announcement.send", key,
    run: async tx => {
      const employees = await tx.employee.findMany({
        where: { ...eligibleEmployees(plantId), id: { in: ids } },
        select: { userId: true },
      });
      if (employees.length !== ids.length || employees.some(employee => !employee.userId)) {
        throw new AppError(400, "VALIDATION", "Choose active employees with a login in this plant.");
      }
      const userIds = [...new Set(employees.flatMap(employee => employee.userId ? [employee.userId] : []))];
      const id = uuidv7();
      await tx.announcement.create({ data: {
        id, plantId, senderId: session.userId, title: input.title, message: input.message,
        recipients: { createMany: { data: userIds.map(userId => ({ userId })) } },
      } });
      await audit(tx, {
        userId: session.userId, action: "announcement.send", resource: "announcement", resourceId: id,
        payload: { recipientCount: userIds.length },
      });
      return { id, recipientCount: userIds.length };
    },
  });
}

export async function hideAnnouncement(session: SessionUser, id: string) {
  const result = await prisma.announcementRecipient.updateMany({
    where: { ...inboxScope(session), announcementId: id, hiddenAt: null },
    data: { hiddenAt: new Date() },
  });
  return { hidden: result.count > 0 };
}
