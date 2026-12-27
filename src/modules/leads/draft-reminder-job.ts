import { prisma } from "@/db";
import { when } from "@/lib/format";
import { notifyUsers } from "@/lib/inventory/post";
import { sendEmail } from "@/lib/mail/send-email";
import { addLeadActivity } from "@/modules/leads/record";
import {
  leadDraftReminderHours,
  leadDraftReminderMs,
  leadDraftResumePath,
  leadDraftResumeUrl,
} from "@/modules/leads/draft-config";

function inactiveSince(lead: {
  lastMeaningfulActivityAt: Date | null;
  createdAt: Date;
}) {
  return lead.lastMeaningfulActivityAt ?? lead.createdAt;
}

async function safeSendEmail(input: { to: string; subject: string; text: string }) {
  try {
    await sendEmail(input);
    return true;
  } catch (error) {
    console.error("[lead.draft.email]", input.to, error);
    return false;
  }
}

export async function runLeadDraftReminderJob(now = new Date()) {
  const intervalMs = leadDraftReminderMs();
  const hours = leadDraftReminderHours();
  const drafts = await prisma.lead.findMany({
    where: {
      deletedAt: null,
      status: "DRAFT",
      draftEscalatedAt: null,
    },
    select: {
      id: true,
      plantId: true,
      leadNumber: true,
      customerName: true,
      createdAt: true,
      createdById: true,
      lastMeaningfulActivityAt: true,
      draftReminderCount: true,
      draftReminder1At: true,
      draftReminder2At: true,
      createdBy: { select: { id: true, name: true, email: true } },
    },
  });

  let reminder1 = 0;
  let reminder2 = 0;
  let escalated = 0;

  for (const lead of drafts) {
    if (!lead.createdById || !lead.createdBy) continue;
    const anchor = inactiveSince(lead).getTime();

    if (lead.draftReminderCount === 0) {
      if (now.getTime() - anchor < intervalMs) continue;

      const claimed = await prisma.lead.updateMany({
        where: {
          id: lead.id,
          status: "DRAFT",
          deletedAt: null,
          draftReminderCount: 0,
          draftEscalatedAt: null,
        },
        data: {
          draftReminderCount: 1,
          draftReminder1At: now,
        },
      });
      if (!claimed.count) continue;

      await prisma.$transaction(async (tx) => {
        await notifyUsers(tx, {
          userIds: [lead.createdById!],
          type: "lead.draft.reminder1",
          title: `Draft reminder · ${lead.leadNumber}`,
          body: `Reminder: Your Lead ${lead.leadNumber} is still incomplete and saved as Draft. Please review and complete it.`,
          href: leadDraftResumePath(lead.id),
          payload: { leadId: lead.id, reminder: 1 },
        });
        await addLeadActivity(tx, {
          leadId: lead.id,
          userId: lead.createdById!,
          activityType: "draft_reminder_1",
          description: `First draft reminder sent after ${hours}h of inactivity.`,
          skipLeadUpdate: true,
        });
      });
      reminder1 += 1;
      continue;
    }

    if (lead.draftReminderCount === 1) {
      const sinceReminder1 = lead.draftReminder1At?.getTime() ?? anchor;
      if (now.getTime() - sinceReminder1 < intervalMs) continue;

      const claimed = await prisma.lead.updateMany({
        where: {
          id: lead.id,
          status: "DRAFT",
          deletedAt: null,
          draftReminderCount: 1,
          draftEscalatedAt: null,
        },
        data: {
          draftReminderCount: 2,
          draftReminder2At: now,
        },
      });
      if (!claimed.count) continue;

      await prisma.$transaction(async (tx) => {
        await notifyUsers(tx, {
          userIds: [lead.createdById!],
          type: "lead.draft.reminder2",
          title: `Second draft reminder · ${lead.leadNumber}`,
          body: `Second Reminder: Lead ${lead.leadNumber} is still pending in Draft status. Please take action and complete the lead.`,
          href: leadDraftResumePath(lead.id),
          payload: { leadId: lead.id, reminder: 2 },
        });
        await addLeadActivity(tx, {
          leadId: lead.id,
          userId: lead.createdById!,
          activityType: "draft_reminder_2",
          description: `Second draft reminder sent after another ${hours}h.`,
          skipLeadUpdate: true,
        });
      });
      reminder2 += 1;
      continue;
    }

    if (lead.draftReminderCount >= 2) {
      const sinceReminder2 = lead.draftReminder2At?.getTime() ?? lead.draftReminder1At?.getTime() ?? anchor;
      if (now.getTime() - sinceReminder2 < intervalMs) continue;

      const creatorEmployee = await prisma.employee.findFirst({
        where: { userId: lead.createdById, plantId: lead.plantId, active: true },
        select: { id: true, name: true, email: true, phone: true },
      });

      let escalatedToUserId: string | null = null;
      let escalatedToEmployeeId: string | null = null;
      let seniorName = "";

      await prisma.$transaction(async (tx) => {
        const still = await tx.lead.findFirst({
          where: {
            id: lead.id,
            status: "DRAFT",
            deletedAt: null,
            draftEscalatedAt: null,
            draftReminderCount: { gte: 2 },
          },
          select: { id: true },
        });
        if (!still) return;

        const admin = await tx.user.findFirst({
          where: { disabledAt: null, deletedAt: null, plantAccess: { some: { plantId: lead.plantId } },
            userRoles: { some: { role: { code: "admin" } } }, id: { not: lead.createdById! } },
          select: { id: true, name: true, employee: { select: { id: true } } }, orderBy: { id: "asc" },
        });
        const target = admin && { userId: admin.id, employeeId: admin.employee?.id, name: admin.name, source: "admin" };
        escalatedToUserId = target?.userId ?? null;
        escalatedToEmployeeId = target?.employeeId ?? null;
        seniorName = target?.name ?? "";

        await tx.lead.update({
          where: { id: lead.id },
          data: {
            draftEscalatedAt: now,
            draftEscalatedToUserId: escalatedToUserId,
            draftEscalatedToEmployeeId: escalatedToEmployeeId,
          },
        });

        const employeeName = creatorEmployee?.name || lead.createdBy?.name || "Employee";
        if (target?.userId) {
          await notifyUsers(tx, {
            userIds: [target.userId],
            type: "lead.draft.escalation",
            title: `Draft escalation · ${lead.leadNumber}`,
            body: `Escalation Alert: Employee ${employeeName} has not taken action on Lead ${lead.leadNumber} despite two reminders. The lead is still incomplete and pending in Draft status.`,
            href: leadDraftResumePath(lead.id),
            payload: { leadId: lead.id, employeeName, reminderCount: 2 },
          });
        }

        await addLeadActivity(tx, {
          leadId: lead.id,
          userId: lead.createdById!,
          activityType: "draft_escalated",
          description: target
            ? `Draft escalated to ${target.name} (${target.source}).`
            : "Draft escalation attempted but no plant admin was found.",
          skipLeadUpdate: true,
        });
      });

      // Skip emails if claim lost (transaction no-op)
      const refreshed = await prisma.lead.findFirst({
        where: { id: lead.id, draftEscalatedAt: { not: null } },
        select: { draftEscalatedAt: true, draftEscalatedToUserId: true, draftEscalatedToEmployeeId: true },
      });
      if (!refreshed?.draftEscalatedAt) continue;

      const resumeUrl = leadDraftResumeUrl(lead.id);
      const employeeName = creatorEmployee?.name || lead.createdBy?.name || "Employee";
      const employeeContact =
        creatorEmployee?.email ||
        creatorEmployee?.phone ||
        lead.createdBy?.email ||
        "—";

      const commonBody = [
        `Lead ID: ${lead.leadNumber}`,
        `Lead creation date: ${when(lead.createdAt)}`,
        `Original employee: ${employeeName}`,
        `Employee contact: ${employeeContact}`,
        `Current status: Draft`,
        `Reminders sent: 2`,
        `Escalation reason: No meaningful action after two ${hours}-hour reminders.`,
        seniorName ? `Escalated to: ${seniorName}` : null,
        `Open lead: ${resumeUrl}`,
      ]
        .filter(Boolean)
        .join("\n");

      if (lead.createdBy?.email) {
        await safeSendEmail({
          to: lead.createdBy.email,
          subject: `Action Required: Your Lead ${lead.leadNumber} Is Still Incomplete`,
          text: `${commonBody}\n\nPlease resume and complete this draft lead.`,
        });
      }

      let seniorEmail: string | null = null;
      if (refreshed.draftEscalatedToUserId) {
        const user = await prisma.user.findUnique({
          where: { id: refreshed.draftEscalatedToUserId },
          select: { email: true },
        });
        seniorEmail = user?.email?.trim() || null;
      }
      if (!seniorEmail && refreshed.draftEscalatedToEmployeeId) {
        const emp = await prisma.employee.findUnique({
          where: { id: refreshed.draftEscalatedToEmployeeId },
          select: { email: true },
        });
        seniorEmail = emp?.email?.trim() || null;
      }
      if (seniorEmail) {
        await safeSendEmail({
          to: seniorEmail,
          subject: `Lead Draft Escalation: Pending Action by ${employeeName}`,
          text:
            `Employee ${employeeName} has not completed Lead ${lead.leadNumber} despite two reminders.\n\n` +
            `${commonBody}`,
        });
      }

      escalated += 1;
    }
  }

  return {
    scanned: drafts.length,
    reminder1,
    reminder2,
    escalated,
    intervalHours: hours,
  };
}
