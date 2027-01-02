import { leadScope } from "./access";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/db";
import { primaryPlant } from "@/lib/access";
import type { SessionUser } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { formatDate, when } from "@/lib/format";
import { uuidv7 } from "@/lib/ids";
import { notifyUsers, runCommand } from "@/lib/inventory/post";
import { allow } from "@/modules/shared/allow";
import { addLeadActivity } from "./record";
import { isOpenLeadStatus } from "./follow-up";
import { meetingInviteSetup } from "./meeting-invite";
import { callOutcomes } from "./call-outcomes";

function taskAssigneeScope(session: SessionUser, plantId: string): Prisma.EmployeeWhereInput | null {
  const admin = session.roles.has("admin");
  if (!admin && !(session.roles.has("manager") && session.employeeId)) return null;
  return {
    plantId, active: true, loginEnabled: true, deletedAt: null,
    user: { is: { id: { not: session.userId }, disabledAt: null, deletedAt: null, plantAccess: { some: { plantId } } } },
    ...(admin ? {} : { supervisorId: session.employeeId }),
  };
}

export async function listLeadTaskAssignees(session: SessionUser, plantId: string) {
  const where = taskAssigneeScope(session, plantId);
  return where ? prisma.employee.findMany({
    where, select: { id: true, name: true, code: true }, orderBy: [{ name: "asc" }, { code: "asc" }],
  }) : [];
}

const subject = z.string().trim().min(2).max(200);
const time = z.iso.datetime({ offset: true });
const meetingTime = { startsAt: time, endsAt: time, location: z.string().trim().max(250) };
export const workSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("task"), subject, date: z.iso.date(), employeeId: z.string().uuid().optional() }),
  z.object({ kind: z.literal("call"), subject, startsAt: time }),
  z.object({ kind: z.literal("meeting"), subject, ...meetingTime,
    online: z.boolean().optional(), inviteEmail: z.email().max(254).optional() }),
  z.object({ kind: z.literal("reschedule-meeting"), id: z.uuid(), ...meetingTime }),
  z.object({ kind: z.literal("cancel-meeting"), id: z.uuid() }),
  z.object({ kind: z.literal("reschedule-call"), id: z.uuid(), startsAt: time }),
  z.object({ kind: z.literal("reschedule-task"), id: z.uuid(), date: z.iso.date() }),
  z.object({ kind: z.literal("call-outcome"), id: z.uuid(), outcome: z.enum(callOutcomes), notes: z.string().trim().max(2000) }),
  z.object({ kind: z.literal("complete"), type: z.enum(["task", "call"]), id: z.string().uuid() }),
]).refine(input => (input.kind !== "meeting" && input.kind !== "reschedule-meeting") || Date.parse(input.endsAt) > Date.parse(input.startsAt),
  { message: "The meeting must end after it starts." });

export async function changeLeadWork(session: SessionUser, leadId: string, input: z.infer<typeof workSchema>, key: string | null) {
  allow(session, "lead.manage");
  allow(session, "dashboard.view");
  const userId = session.userId;
  const plantId = primaryPlant(session);
  return runCommand({
    userId, key, route: "lead.work." + leadId,
    run: async tx => {
      const lead = await tx.lead.findFirst({
        where: { id: leadId, ...leadScope(session, "manage"), plantId, status: { notIn: ["DRAFT", "DISCARDED"] } },
        select: { leadNumber: true, status: true, customerName: true },
      });
      if (!lead) throw new AppError(404, "NOT_FOUND", "Lead unavailable.");
      const common = { leadId, plantId };
      let description: string;
      let activityType: string;
      let meetingId: string | undefined;
      const isAdmin = session.roles.has("admin");
      if (input.kind === "cancel-meeting" || input.kind === "reschedule-meeting") {
        const cancelled = input.kind === "cancel-meeting";
        const [meeting] = await tx.meeting.updateManyAndReturn({
          where: { ...common, id: input.id, cancelledAt: null, ...(isAdmin ? {} : { hostId: userId }) },
          data: {
            ...(cancelled ? { cancelledAt: new Date() } : {
              startsAt: new Date(input.startsAt), endsAt: new Date(input.endsAt), location: input.location || null,
            }),
            inviteRevision: { increment: 1 },
          },
          select: { id: true, title: true, startsAt: true, inviteEmail: true, inviteStatus: true },
        });
        if (!meeting) throw new AppError(404, "NOT_FOUND", "Active meeting not found.");
        if (meeting.inviteEmail) {
          await tx.meeting.update({ where: { id: meeting.id }, data: {
            inviteStatus: "pending", ...(meeting.inviteStatus === "sending" ? {} : { inviteAttemptAt: null }),
          } });
          meetingId = meeting.id;
        }
        activityType = cancelled ? "meeting_cancelled" : "meeting_rescheduled";
        description = cancelled ? meeting.title : meeting.title + " · " + when(meeting.startsAt);
      } else if (input.kind === "reschedule-task") {
        const dueDate = new Date(input.date);
        const [task] = await tx.task.updateManyAndReturn({
          where: { ...common, id: input.id, status: { not: "completed" },
            ...(isAdmin ? {} : { OR: [{ ownerId: userId }, { createdById: userId }] }) },
          data: { dueDate }, select: { id: true, subject: true, ownerId: true },
        });
        if (!task) throw new AppError(404, "NOT_FOUND", "Open task not found.");
        if (task.ownerId !== userId) await notifyUsers(tx, {
          userIds: [task.ownerId], type: "lead.task.rescheduled", title: "Task due date changed",
          body: task.subject + " · Due " + formatDate(dueDate), href: "/tasks/" + task.id,
        });
        activityType = "task_rescheduled";
        description = task.subject + " · Due " + formatDate(dueDate);
      } else if (input.kind === "reschedule-call" || input.kind === "call-outcome") {
        const outcome = input.kind === "call-outcome";
        const [call] = await tx.call.updateManyAndReturn({
          where: { ...common, id: input.id, status: "scheduled", ...(isAdmin ? {} : { ownerId: userId }) },
          data: outcome
            ? { status: "completed", result: input.outcome, description: input.notes || null }
            : { startsAt: new Date(input.startsAt) },
          select: { subject: true, startsAt: true },
        });
        if (!call) throw new AppError(404, "NOT_FOUND", "Scheduled call not found.");
        activityType = outcome ? "call_outcome" : "call_rescheduled";
        description = outcome
          ? [call.subject, input.outcome, input.notes].filter(Boolean).join(" · ")
          : call.subject + " · " + when(call.startsAt);
      } else if (input.kind === "complete") {
        const where = { ...common, id: input.id, ownerId: userId, status: { not: "completed" } };
        const options = { where, data: { status: "completed" }, select: { subject: true } };
        const [row] = input.type === "task"
          ? await tx.task.updateManyAndReturn(options)
          : await tx.call.updateManyAndReturn(options);
        if (!row) throw new AppError(409, "CONFLICT", "Only your open activities can be completed.");
        description = row.subject;
        activityType = input.type + "_completed";
      } else {
        if (!isOpenLeadStatus(lead.status)) throw new AppError(409, "INVALID_STATE", "This lead is closed.");
        const data = { ...common, id: uuidv7(), createdById: userId };
        const relatedTo = lead.leadNumber;
        activityType = input.kind === "task" ? "task_created" : input.kind + "_scheduled";
        if (input.kind === "task") {
          const dueDate = new Date(input.date);
          let assignee: { userId: string | null; name: string } | null = null;
          if (input.employeeId) {
            const scope = taskAssigneeScope(session, plantId);
            if (!scope) throw new AppError(403, "FORBIDDEN", "You can only assign this task to yourself.");
            assignee = await tx.employee.findFirst({
              where: { ...scope, id: input.employeeId }, select: { userId: true, name: true },
            });
            if (!assignee?.userId) throw new AppError(400, "VALIDATION", "Choose an eligible employee with an active login.");
          }
          await tx.task.create({ data: { ...data, ownerId: assignee?.userId ?? userId, subject: input.subject, dueDate } });
          if (assignee?.userId) {
            await notifyUsers(tx, {
              userIds: [assignee.userId], type: "lead.task.assigned", title: "Lead task assigned to you",
              body: `${session.name} assigned “${input.subject}” for ${lead.leadNumber}, due ${formatDate(dueDate)}.`,
              href: "/tasks/" + data.id,
              payload: { taskId: data.id, leadId },
            });
          }
          description = input.subject + " · Due " + formatDate(dueDate) + (assignee ? " · Assigned to " + assignee.name : "");
        } else {
          const startsAt = new Date(input.startsAt);
          if (input.kind === "call") {
            await tx.call.create({ data: { ...data, ownerId: userId, subject: input.subject, startsAt, relatedTo, callFor: lead.customerName } });
          } else {
            await tx.meeting.create({ data: {
              ...data, hostId: userId, title: input.subject, startsAt, endsAt: new Date(input.endsAt),
              relatedTo, location: input.location || null, venue: input.online ? "online" : "client_location",
              ...meetingInviteSetup(!!input.online, input.inviteEmail),
            } });
            if (input.inviteEmail) meetingId = data.id;
          }
          description = input.subject + " · " + when(startsAt);
        }
      }
      await addLeadActivity(tx, { leadId, userId, description, activityType });
      return { id: leadId, meetingId: meetingId ?? null };
    },
  });
}

export async function listLeadWork(leadId: string, plantId: string, userId: string, admin = false) {
  const where = { leadId, plantId };
  const owner = { select: { name: true, id: true } };
  const [tasks, calls, meetings] = await Promise.all([
    prisma.task.findMany({ where: { ...where, status: { not: "completed" } }, select: { id: true, subject: true, dueDate: true, createdById: true, owner } }),
    prisma.call.findMany({ where: { ...where, status: "scheduled" }, select: { id: true, subject: true, startsAt: true, owner } }),
    prisma.meeting.findMany({ where: { ...where, cancelledAt: null, endsAt: { gt: new Date() } }, select: {
      id: true, title: true, startsAt: true, endsAt: true, location: true, host: owner, inviteStatus: true, meetingUrl: true,
    } }),
  ]);
  return [
    ...tasks.map(t => ({ id: t.id, type: "task" as const, subject: t.subject, at: t.dueDate, date: formatDate(t.dueDate), owner: t.owner,
      canEdit: admin || t.createdById === userId || t.owner.id === userId })),
    ...calls.map(c => ({ id: c.id, type: "call" as const, subject: c.subject, at: c.startsAt, date: when(c.startsAt), owner: c.owner,
      canEdit: admin || c.owner.id === userId })),
    ...meetings.map(m => ({
      id: m.id, type: "meeting" as const, subject: m.title, at: m.startsAt, owner: m.host,
      date: [when(m.startsAt) + " – " + when(m.endsAt), m.location].filter(Boolean).join(" · "),
      canEdit: admin || m.host.id === userId, endsAt: m.endsAt.toISOString(), location: m.location,
      inviteStatus: m.inviteStatus, meetingUrl: m.meetingUrl,
    })),
  ].sort((a, b) => (a.at?.getTime() ?? Infinity) - (b.at?.getTime() ?? Infinity))
    .map(({ at, owner, ...item }) => ({
      ...item, startsAt: at?.toISOString() ?? null,
      owner: owner.name, mine: owner.id === userId,
    }));
}
