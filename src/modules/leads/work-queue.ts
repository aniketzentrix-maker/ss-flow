import type { Prisma } from "@prisma/client";
import { prisma } from "@/db";
import type { SessionUser } from "@/lib/auth/session";
import { formatDate, when } from "@/lib/format";
import { hasPermission } from "@/lib/rbac/authz";
import { leadScope } from "./access";
import { LEAD_TERMINAL_STATUSES } from "./follow-up";

export function canViewTeamQueue(session: SessionUser) {
  return hasPermission(session, "lead.manage") && !session.transfersOnly;
}

export function indiaQueueDay(now: Date) {
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" }).format(now);
  const start = new Date(day + "T00:00:00+05:30");
  return { start, end: new Date(start.getTime() + 86_400_000), date: new Date(day + "T00:00:00Z") };
}

export type QueueKind = "call" | "meeting" | "task" | "follow-up" | "unassigned";
export type QueueItem = {
  id: string;
  kind: QueueKind;
  title: string;
  time: string;
  owner: string;
  lead: string | null;
  href: string;
  overdue: boolean;
};

const leadSelect = { id: true, leadNumber: true, customerName: true } as const;
const ownerSelect = { name: true } as const;

export async function loadLeadQueue(session: SessionUser, team = false, limit = 25, now = new Date(), page = 1, kind?: QueueKind) {
  team = team && canViewTeamQueue(session);
  const skipFor = (group: QueueKind) => group === kind ? (page - 1) * limit : 0;
  const { start, end, date } = indiaQueueDay(now);
  const scope = leadScope(session);
  const plant = { plantId: { in: session.plantIds.slice(0, 1) } };
  const canSeeActivities = hasPermission(session, "dashboard.view");
  // Team activity visibility follows the existing lead scope. Standalone team activities
  // are shown to admins, or to their owner in the personal queue.
  const linked = { lead: { is: scope } };
  const activityAccess = {
    OR: [linked, ...(!team || session.roles.has("admin") ? [{ leadId: null }] : [])],
  };
  const owner = team ? {} : { ownerId: session.userId };
  const taskFilter = {
    ...plant, ...owner,
    ...(team ? activityAccess : { OR: [{ leadId: null }, { lead: { is: { deletedAt: null } } }] }),
    dueDate: { lt: date }, status: { not: "completed" },
  };
  const callsFilter = {
    ...plant, ...owner, ...activityAccess, status: "scheduled", startsAt: { gte: start, lt: end },
  };
  const meetingsFilter = {
    ...plant, ...activityAccess, ...(team ? {} : { hostId: session.userId }),
    startsAt: { lt: end }, endsAt: { gt: now }, cancelledAt: null,
  };
  const openLead: Prisma.LeadWhereInput = {
    ...scope, status: { notIn: ["DRAFT", "DISCARDED", ...LEAD_TERMINAL_STATUSES] },
  };
  const followUpFilter: Prisma.LeadWhereInput = {
    ...openLead, nextFollowUpAt: { lt: end },
    ...(!team ? { AND: [{ OR: [
      ...(session.employeeId ? [{ assigneeId: session.employeeId }] : []),
      { assigneeId: null, createdById: session.userId },
      { transfers: { some: { userId: session.userId } } },
    ] }] } : {}),
  };
  const unassignedFilter = { ...openLead, assigneeId: null };

  const [tasks, calls, meetings, followUps, unassigned] = await Promise.all([
    canSeeActivities ? prisma.task.findMany({
      where: taskFilter, orderBy: [{ dueDate: "asc" }, { id: "asc" }], take: limit, skip: skipFor("task"),
      select: { id: true, subject: true, dueDate: true, lead: { select: leadSelect }, owner: { select: ownerSelect } },
    }) : [],
    canSeeActivities ? prisma.call.findMany({
      where: callsFilter, orderBy: [{ startsAt: "asc" }, { id: "asc" }], take: limit, skip: skipFor("call"),
      select: { id: true, subject: true, startsAt: true, lead: { select: leadSelect }, owner: { select: ownerSelect } },
    }) : [],
    canSeeActivities ? prisma.meeting.findMany({
      where: meetingsFilter, orderBy: [{ startsAt: "asc" }, { id: "asc" }], take: limit, skip: skipFor("meeting"),
      select: { id: true, title: true, startsAt: true, endsAt: true, allDay: true, lead: { select: leadSelect }, host: { select: ownerSelect } },
    }) : [],
    prisma.lead.findMany({
      where: followUpFilter, orderBy: [{ nextFollowUpAt: "asc" }, { id: "asc" }], take: limit, skip: skipFor("follow-up"),
      select: { ...leadSelect, nextFollowUpAt: true, assignee: { select: ownerSelect } },
    }),
    team ? prisma.lead.findMany({
      where: unassignedFilter, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: limit, skip: skipFor("unassigned"),
      select: { ...leadSelect, createdAt: true },
    }) : [],
  ]);

  const counts = await Promise.all([
    canSeeActivities && (calls.length === limit || (page > 1 && kind === "call")) ? prisma.call.count({ where: callsFilter }) : calls.length,
    canSeeActivities && (meetings.length === limit || (page > 1 && kind === "meeting")) ? prisma.meeting.count({ where: meetingsFilter }) : meetings.length,
    canSeeActivities && (tasks.length === limit || (page > 1 && kind === "task")) ? prisma.task.count({ where: taskFilter }) : tasks.length,
    (followUps.length === limit || (page > 1 && kind === "follow-up")) ? prisma.lead.count({ where: followUpFilter }) : followUps.length,
    team && (unassigned.length === limit || (page > 1 && kind === "unassigned")) ? prisma.lead.count({ where: unassignedFilter }) : unassigned.length,
  ]);
  const items: QueueItem[] = [
    ...calls.map(row => ({ id: row.id, kind: "call" as const, title: row.subject, time: when(row.startsAt), owner: row.owner.name,
      lead: row.lead?.leadNumber ?? null, href: row.lead ? "/leads/" + row.lead.id : "/calls", overdue: row.startsAt < now })),
    ...meetings.map(row => ({ id: row.id, kind: "meeting" as const, title: row.title, time: row.allDay ? "All day" : when(row.startsAt), owner: row.host.name,
      lead: row.lead?.leadNumber ?? null, href: row.lead ? "/leads/" + row.lead.id : "/meetings", overdue: false })),
    ...tasks.map(row => ({ id: row.id, kind: "task" as const, title: row.subject, time: formatDate(row.dueDate), owner: row.owner.name,
      lead: row.lead?.leadNumber ?? null, href: row.lead ? (team ? "/leads/" + row.lead.id : "/tasks/" + row.id) : "/tasks", overdue: true })),
    ...followUps.map(row => ({ id: row.id, kind: "follow-up" as const, title: row.customerName, time: when(row.nextFollowUpAt),
      owner: row.assignee?.name ?? "Unassigned", lead: row.leadNumber, href: "/leads/" + row.id,
      overdue: !!row.nextFollowUpAt && row.nextFollowUpAt < now })),
    ...unassigned.map(row => ({ id: row.id, kind: "unassigned" as const, title: row.customerName, time: formatDate(row.createdAt),
      owner: "Unassigned", lead: row.leadNumber, href: "/leads/" + row.id, overdue: false })),
  ];
  return {
    items,
    counts: { call: counts[0], meeting: counts[1], task: counts[2], "follow-up": counts[3], unassigned: counts[4] },
  };
}
