import { leadScope } from "@/modules/leads/access";
import { z } from "zod";
import { plantIdsForSession, requirePermission } from "@/lib/access";
import { idempotencyKey, jsonData, jsonError, readJson } from "@/lib/api";
import { AppError } from "@/lib/errors";
import { uuidv7 } from "@/lib/ids";
import { runCommand } from "@/lib/inventory/post";
import { LEAD_PRIORITIES, leadPriorityLabel } from "@/modules/leads/status";

const schema = z.object({
  rows: z.array(z.object({ id: z.string().uuid(), version: z.string().datetime() })).min(1).max(50),
  change: z.union([
    z.object({ priority: z.enum(LEAD_PRIORITIES) }).strict(),
    z.object({ assigneeId: z.string().uuid() }).strict(),
  ]),
});

export async function POST(request: Request) {
  try {
    const session = await requirePermission("lead.manage");
    const { rows, change } = await readJson(request, schema);
    const plantIds = await plantIdsForSession(session);
    const result = await runCommand({
      userId: session.userId,
      route: "lead.bulk",
      key: idempotencyKey(request),
      run: async tx => {
        const scope = { ...leadScope(session, "manage"), plantId: { in: plantIds }, deletedAt: null };
        const leads = await tx.lead.findMany({
          where: { ...scope, id: { in: rows.map(row => row.id) } },
          select: {
            id: true, plantId: true, status: true, updatedAt: true, priority: true,
            assigneeId: true, assignee: { select: { name: true } }, leadNumber: true,
          },
        });
        const versions = new Map(rows.map(row => [row.id, row.version]));
        const conflict = new AppError(409, "CONFLICT", "Selection changed. Refresh and review the leads.");
        if (leads.length !== rows.length || leads.some(lead => versions.get(lead.id) !== lead.updatedAt.toISOString())) {
          throw conflict;
        }
        if (leads.some(lead => ["DRAFT", "DISCARDED", "CONVERTED"].includes(lead.status))) {
          throw new AppError(409, "INVALID_STATE", "Deselect drafts, discarded and converted leads.");
        }
        const employee = "assigneeId" in change
          ? await tx.employee.findFirst({
              where: { id: change.assigneeId, plantId: { in: plantIds }, deletedAt: null },
              select: { plantId: true, name: true, userId: true },
            })
          : null;
        if ("assigneeId" in change && (!employee || leads.some(lead => lead.plantId !== employee.plantId))) {
          throw new AppError(400, "VALIDATION", "Choose an employee from the same plant as all selected leads.");
        }
        const changed = leads.filter(lead => "priority" in change
          ? lead.priority !== change.priority : lead.assigneeId !== change.assigneeId);
        if (!changed.length) return { count: 0 };
        const updated = await tx.lead.updateMany({
          where: { ...scope, OR: changed.map(({ id, updatedAt }) => ({ id, updatedAt })) },
          data: { ...change, lastActivityAt: new Date() },
        });
        if (updated.count !== changed.length) throw conflict;
        await tx.leadActivity.createMany({
          data: changed.map(lead => ({
            id: uuidv7(), leadId: lead.id, performedById: session.userId,
            activityType: employee ? "assignment" : "priority_changed",
            description: "priority" in change
              ? `Priority changed from ${leadPriorityLabel(lead.priority)} to ${leadPriorityLabel(change.priority)}.`
              : `Reassigned from ${lead.assignee?.name ?? "Unassigned"} to ${employee?.name}.`,
          })),
        });
        const userId = employee?.userId;
        if (userId) {
          await tx.notification.createMany({
            data: changed.map(lead => ({
              id: uuidv7(), userId, title: "Lead assigned to you",
              body: `${lead.leadNumber} needs follow-up.`, href: `/leads/${lead.id}`,
            })),
          });
        }
        return { count: changed.length };
      },
    });
    return jsonData(result);
  } catch (error) {
    return jsonError(error);
  }
}
