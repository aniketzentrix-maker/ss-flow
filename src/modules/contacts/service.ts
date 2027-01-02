import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/db";
import type { SessionUser } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { uuidv7 } from "@/lib/ids";
import { runCommand } from "@/lib/inventory/post";
import { hasPermission } from "@/lib/rbac/authz";
import { leadScope } from "@/modules/leads/access";

export const contactSources = ["saved", "leads", "employees", "suppliers"] as const;
export type ContactSource = (typeof contactSources)[number];
export type ContactRow = {
  source: ContactSource;
  id: string;
  name: string;
  phone: string | null;
  version?: string;
  href?: string;
  canDiscuss?: boolean;
};

const fields = {
  name: z.string().trim().min(1, "Enter a name.").max(160),
  phone: z.string().trim().max(40).refine(value =>
    /^\+?[\d ().-]+$/.test(value) && /^\d{5,15}$/.test(value.replace(/\D/g, "")), "Enter a valid phone number."),
};

export const contactChange = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), ...fields }),
  z.object({ action: z.literal("update"), id: z.uuid(), version: z.iso.datetime(), ...fields }),
]);

export const contactDiscussionSchema = z.object({
  leadId: z.uuid(),
  subject: z.string().trim().min(1, "Enter a subject.").max(160),
  date: z.iso.date(),
  description: z.string().trim().min(3, "Add a brief summary of the discussion.").max(2000),
});

export const contactHistorySchema = z.union([
  z.object({ source: z.enum(["leads", "employees", "suppliers"]), contactId: z.uuid() }),
  z.object({ leadId: z.uuid() }).transform(({ leadId }) => ({ source: "leads" as const, contactId: leadId })),
]);

export const personDiscussionSchema = z.object({
  source: z.enum(["employees", "suppliers"]),
  contactId: z.uuid(),
  subject: z.string().trim().min(1, "Enter a subject.").max(160),
  date: z.iso.date(),
  description: z.string().trim().min(3, "Add a brief summary of the discussion.").max(2000),
});

type Group = { source: ContactSource; rows: ContactRow[]; total: number; page: number; lastPage: number; unavailable?: boolean };

function savedContacts(db: Pick<Prisma.TransactionClient, "savedContact">) {
  const model = db.savedContact;
  if (!model) {
    throw new AppError(503, "CLIENT_OUT_OF_DATE", "Contacts are temporarily unavailable. Restart the server with the current database client.");
  }
  return model;
}

export async function listContacts(session: SessionUser, source: ContactSource | "all", page: number, query: string) {
  const { userId } = session;
  const plantId = { in: session.plantIds.slice(0, 1) };
  const isSupplier = session.roles.has("supplier") && !session.roles.has("admin");
  const canSeeEmployees = hasPermission(session, "employee.manage") || hasPermission(session, "employee.view");
  const sources: ContactSource[] = ["saved"];
  if (hasPermission(session, "lead.view")) sources.push("leads");
  if (canSeeEmployees) sources.push("employees");
  if (isSupplier || ["supplier.view", "supplier.manage", "purchase.manage"].some(code => hasPermission(session, code))) {
    sources.push("suppliers");
  }

  const contains = { contains: query, mode: "insensitive" } as const;
  const digits = query.replace(/\D/g, "");
  const size = source === "all" ? 5 : 20;
  const groups = await Promise.all(sources.filter(kind => source === "all" || source === kind).map(async (kind): Promise<Group> => {
    async function paginate(
      count: () => Promise<number>,
      find: (args: { skip: number; take: number }) => Promise<ContactRow[]>,
    ): Promise<Group> {
      const total = await count();
      const lastPage = Math.max(1, Math.ceil(total / size));
      const current = source === "all" ? 1 : Math.min(page, lastPage);
      const rows = total ? await find({ skip: (current - 1) * size, take: size }) : [];
      return { source: kind, rows, total, page: current, lastPage };
    }

    switch (kind) {
      case "saved": {
        const where = { userId, OR: [{ name: contains }, { phone: contains }] };
        try {
          const model = savedContacts(prisma);
          return await paginate(() => model.count({ where }), async args => {
            const rows = await model.findMany({
              ...args, where, orderBy: [{ name: "asc" }, { id: "asc" }],
              select: { id: true, name: true, phone: true, updatedAt: true },
            });
            return rows.map(({ updatedAt, ...row }) => ({ ...row, source: kind, version: updatedAt.toISOString() }));
          });
        } catch (error) {
          if (source !== "all") throw error;
          console.error("Unable to load saved contacts", error);
          return { source: kind, rows: [], total: 0, page: 1, lastPage: 1, unavailable: true };
        }
      }
      case "leads": {
        const where: Prisma.LeadWhereInput = {
          ...leadScope(session), status: { notIn: ["DRAFT", "DISCARDED"] },
          ...(query && { AND: [{ OR: [
            { customerName: contains }, { contactPerson: contains }, { companyName: contains }, { phone: contains },
            ...(digits ? [{ phoneNormalized: { contains: digits } }] : []),
          ] }] }),
        };
        return paginate(() => prisma.lead.count({ where }), async args => {
          const rows = await prisma.lead.findMany({
            ...args, where, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            select: { id: true, customerName: true, contactPerson: true, phone: true },
          });
          return rows.map(row => ({
            id: row.id, source: kind, name: row.contactPerson?.trim() || row.customerName, phone: row.phone, href: `/leads/${row.id}`,
          }));
        });
      }
      case "employees": {
        const where: Prisma.EmployeeWhereInput = {
          plantId, deletedAt: null,
          ...(query && { OR: [{ name: contains }, { phone: contains }, { user: { phone: contains } }] }),
        };
        return paginate(() => prisma.employee.count({ where }), async args => {
          const rows = await prisma.employee.findMany({
            ...args, where, orderBy: [{ name: "asc" }, { id: "asc" }],
            select: { id: true, name: true, phone: true, user: { select: { phone: true } } },
          });
          return rows.map(({ user, ...row }) => ({
            ...row, source: kind, phone: row.phone?.trim() || user?.phone || null,
            href: hasPermission(session, "employee.manage") ? `/employees/${row.id}` : undefined,
            canDiscuss: hasPermission(session, "employee.manage"),
          }));
        });
      }
      case "suppliers": {
        const where: Prisma.SupplierWhereInput = {
          plantId, archivedAt: null, ...(isSupplier && { portalUser: { id: userId } }),
          ...(query && { OR: [{ name: contains }, { mobile: contains }, { phone: contains }] }),
        };
        return paginate(() => prisma.supplier.count({ where }), async args => {
          const rows = await prisma.supplier.findMany({
            ...args, where, orderBy: [{ name: "asc" }, { id: "asc" }],
            select: { id: true, name: true, mobile: true, phone: true },
          });
          return rows.map(({ mobile, ...row }) => ({
            ...row, source: kind, phone: mobile?.trim() || row.phone,
            canDiscuss: hasPermission(session, "supplier.manage"),
          }));
        });
      }
    }
  }));
  return { sources, groups };
}

export function changeContact(userId: string, input: z.infer<typeof contactChange>, key: string | null) {
  const { name, phone } = input;
  return runCommand({
    userId, route: "saved-contact." + input.action, key,
    run: async tx => {
      const model = savedContacts(tx);
      if (input.action === "create") {
        const id = uuidv7();
        await model.create({ data: { id, userId, name, phone } });
        return { id };
      }
      const result = await model.updateMany({
        where: { id: input.id, userId, updatedAt: new Date(input.version) },
        data: { name, phone },
      });
      if (!result.count) throw new AppError(409, "CONFLICT", "This contact is unavailable or has changed. Reopen it and try again.");
      return { id: input.id };
    },
  });
}

export function recordContactDiscussion(session: SessionUser, input: z.infer<typeof contactDiscussionSchema>, key: string | null) {
  if (!hasPermission(session, "lead.manage")) {
    throw new AppError(403, "FORBIDDEN", "You do not have access to record lead discussions.");
  }
  return runCommand({
    userId: session.userId,
    route: "contact.discussion",
    key,
    run: async tx => {
      const where = { ...leadScope(session, "manage"), id: input.leadId, status: { notIn: ["DRAFT", "DISCARDED"] } };
      const lead = await tx.lead.findFirst({ where, select: { id: true } });
      if (!lead) throw new AppError(404, "NOT_FOUND", "This lead is not available to your account.");

      const date = new Date(input.date + "T00:00:00.000Z");
      await tx.leadActivity.create({
        data: {
          id: uuidv7(),
          leadId: lead.id,
          activityType: "discussion",
          description: `${input.subject.trim()}\n\n${input.description.trim()}`,
          performedById: session.userId,
          createdAt: date,
        },
      });
      await tx.lead.update({ where: { id: lead.id }, data: { lastActivityAt: date } });
      return { id: lead.id };
    },
  });
}

export async function listContactHistory(
  session: SessionUser,
  input: z.infer<typeof contactHistorySchema>,
) {
  if (input.source === "leads") {
    if (!hasPermission(session, "lead.view")) {
      throw new AppError(403, "FORBIDDEN", "You do not have access to view lead discussions.");
    }
    const lead = await prisma.lead.findFirst({
      where: { ...leadScope(session), id: input.contactId, status: { notIn: ["DRAFT", "DISCARDED"] } },
      select: {
        id: true,
        activities: {
          where: { activityType: "discussion" },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 100,
          select: { id: true, description: true, createdAt: true, performedBy: { select: { name: true } } },
        },
      },
    });
    if (!lead) throw new AppError(404, "NOT_FOUND", "This lead is not available to your account.");
    return {
      items: lead.activities.map(item => {
        const [subject = "", ...body] = item.description.split("\n\n");
        return {
          id: item.id,
          subject,
          description: body.join("\n\n"),
          date: item.createdAt.toISOString(),
          employee: item.performedBy.name,
        };
      }),
    };
  }

  const canSeeEmployees = hasPermission(session, "employee.view") || hasPermission(session, "employee.manage");
  const canSeeSuppliers = ["supplier.view", "supplier.manage", "purchase.manage"].some(
    code => hasPermission(session, code),
  );
  if (input.source === "employees" && !canSeeEmployees) {
    throw new AppError(403, "FORBIDDEN", "You do not have access to employee contacts.");
  }
  if (input.source === "suppliers" && !canSeeSuppliers) {
    throw new AppError(403, "FORBIDDEN", "You do not have access to supplier contacts.");
  }
  const plantId = session.plantIds[0];
  if (!plantId) throw new AppError(403, "FORBIDDEN", "No active plant is assigned.");
  const where = input.source === "employees"
    ? { id: input.contactId, plantId, deletedAt: null }
    : { id: input.contactId, plantId, archivedAt: null };
  const contact = input.source === "employees"
    ? await prisma.employee.findFirst({ where, select: { id: true } })
    : await prisma.supplier.findFirst({ where, select: { id: true } });
  if (!contact) throw new AppError(404, "NOT_FOUND", "This contact is not available to your account.");
  const items = await prisma.contactDiscussion.findMany({
    where: {
      plantId,
      ...(input.source === "employees" ? { employeeId: input.contactId } : { supplierId: input.contactId }),
    },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    take: 100,
    select: { id: true, subject: true, description: true, occurredAt: true, performedBy: { select: { name: true } } },
  });
  return {
    items: items.map(item => ({
      id: item.id,
      subject: item.subject,
      description: item.description,
      date: item.occurredAt.toISOString(),
      employee: item.performedBy.name,
    })),
  };
}

export function recordPersonDiscussion(
  session: SessionUser,
  input: z.infer<typeof personDiscussionSchema>,
  key: string | null,
) {
  const permission = input.source === "employees" ? "employee.manage" : "supplier.manage";
  if (!hasPermission(session, permission)) {
    throw new AppError(403, "FORBIDDEN", "You do not have access to record this contact discussion.");
  }
  return runCommand({
    userId: session.userId,
    route: "contact.discussion." + input.source,
    key,
    run: async tx => {
      const plantId = session.plantIds[0];
      if (!plantId) throw new AppError(403, "FORBIDDEN", "No active plant is assigned.");
      const where = input.source === "employees"
        ? { id: input.contactId, plantId, deletedAt: null }
        : { id: input.contactId, plantId, archivedAt: null };
      const contact = input.source === "employees"
        ? await tx.employee.findFirst({ where, select: { id: true } })
        : await tx.supplier.findFirst({ where, select: { id: true } });
      if (!contact) throw new AppError(404, "NOT_FOUND", "This contact is not available to your account.");
      await tx.contactDiscussion.create({
        data: {
          id: uuidv7(),
          plantId,
          employeeId: input.source === "employees" ? input.contactId : null,
          supplierId: input.source === "suppliers" ? input.contactId : null,
          performedById: session.userId,
          subject: input.subject.trim(),
          description: input.description.trim(),
          occurredAt: new Date(input.date + "T00:00:00.000Z"),
        },
      });
      return { id: contact.id };
    },
  });
}
