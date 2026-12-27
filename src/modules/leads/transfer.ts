import { prisma } from "@/db";
import type { SessionUser } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { audit, notifyUsers, runCommand } from "@/lib/inventory/post";
import { allow } from "@/modules/shared/allow";
import { canTransferLead, leadScope, transferEvent } from "./access";
import { addLeadActivity } from "./record";

export async function transferOptions(plantId: string, creatorId: string | null, selected: string[]) {
  const employees = await prisma.employee.findMany({
    where: { plantId, deletedAt: null, active: true },
    select: {
      id: true, name: true, code: true, loginEnabled: true,
      user: { select: {
        id: true, disabledAt: true, deletedAt: true,
        plantAccess: { where: { plantId }, select: { plantId: true } },
      } },
    },
    orderBy: [{ name: "asc" }, { code: "asc" }],
  });
  return employees.map(({ id, name, code, user, loginEnabled }) => {
    const reason = !loginEnabled || !user || user.disabledAt || user.deletedAt || !user.plantAccess.length
      ? "Active login required" : user.id === creatorId ? "Creator" : null;
    return { id, name, code, reason, selected: !reason && !!user && selected.includes(user.id) };
  });
}

export async function transferLead(session: SessionUser, leadId: string, input: {
  employeeIds: string[]; updatedAt: string;
}, key: string | null) {
  allow(session, "lead.manage");
  return runCommand({
    userId: session.userId, route: transferEvent, key,
    run: async tx => {
      const lead = await tx.lead.findFirst({
        where: { id: leadId, ...leadScope(session, "manage") },
        select: {
          plantId: true, leadNumber: true, createdById: true, status: true, updatedAt: true,
          transfers: { select: { userId: true, user: { select: { name: true } } } },
        },
      });
      if (!lead) throw new AppError(404, "NOT_FOUND", "Lead not found.");
      if (!canTransferLead(session, lead)) {
        throw new AppError(403, "FORBIDDEN", "Only the original creator can transfer this lead.");
      }
      if (["DRAFT", "DISCARDED"].includes(lead.status)) {
        throw new AppError(409, "INVALID_STATE", "Submit this lead before transferring it.");
      }
      const ids = [...new Set(input.employeeIds)];
      const employees = await tx.employee.findMany({
        where: {
          id: { in: ids }, plantId: lead.plantId, deletedAt: null, active: true, loginEnabled: true,
          user: { disabledAt: null, deletedAt: null, plantAccess: { some: { plantId: lead.plantId } } },
        },
        select: { id: true, userId: true, name: true },
      });
      if (employees.length !== ids.length || employees.some(e => !e.userId || e.userId === lead.createdById)) {
        throw new AppError(400, "VALIDATION", "Select eligible employees with an active login.");
      }
      const previous = new Set(lead.transfers.map(t => t.userId));
      const next = new Set(employees.map(e => e.userId!));
      const added = employees.filter(e => !previous.has(e.userId!));
      const removed = lead.transfers.filter(t => !next.has(t.userId));
      if (input.updatedAt !== lead.updatedAt.toISOString()) {
        throw new AppError(409, "CONFLICT", "Lead changed. Refresh before saving access.");
      }
      if (!added.length && !removed.length) return { id: leadId };
      const changed = await tx.lead.updateMany({
        where: { id: leadId, updatedAt: lead.updatedAt, ...leadScope(session, "manage") },
        data: { lastActivityAt: new Date() },
      });
      if (!changed.count) throw new AppError(409, "CONFLICT", "Lead changed. Refresh before saving access.");
      if (removed.length) {
        const userId = { in: removed.map(t => t.userId) };
        await tx.leadTransfer.deleteMany({ where: { leadId, userId } });
      }
      if (added.length) {
        const userIds = added.map(e => e.userId!);
        await tx.leadTransfer.createMany({ data: userIds.map(userId => ({ leadId, userId })) });
        await notifyUsers(tx, {
          userIds, type: transferEvent, title: "Lead transferred to you",
          body: `${session.name} transferred ${lead.leadNumber} to you.`,
          href: `/leads/${leadId}`, payload: { leadId },
        });
      }
      await addLeadActivity(tx, {
        leadId, userId: session.userId, activityType: transferEvent, skipLeadUpdate: true,
        description: [
          added.length && `Transferred to ${added.map(e => e.name).join(", ")}.`,
          removed.length && `Access removed for ${removed.map(t => t.user.name).join(", ")}.`,
        ].filter(Boolean).join(" "),
      });
      await audit(tx, {
        action: transferEvent, userId: session.userId, resource: "lead", resourceId: leadId,
        payload: { previous: [...previous], recipients: [...next] },
      });
      return { id: leadId };
    },
  });
}
