import { leadProductFilter } from "./product-filter";
import { Prisma } from "@prisma/client";
import type { SessionUser } from "@/lib/auth/session";
import { plantIdsForSession, primaryPlant } from "@/lib/access";
import { AppError } from "@/lib/errors";
import { uuidv7 } from "@/lib/ids";
import { audit, nextNumber, runCommand } from "@/lib/inventory/post";
import { allow } from "@/modules/shared/allow";
import { leadIdentityPatch } from "@/modules/leads/duplicates";
import { normalizeLeadPriority, type LeadSource } from "@/modules/leads/status";
import { addLeadActivity, recordLeadStatus } from "@/modules/leads/record";
import { normalizeLeadOrderType } from "@/modules/leads/order-type";
import { prisma } from "@/db";

type Tx = Prisma.TransactionClient;

export type LeadDraftUpsertInput = {
  draftId?: string;
  contentHash?: string;
  meaningfulChange?: boolean;
  formSnapshot: Record<string, unknown>;
  queryDate?: string;
  queryTime?: string;
  contactPerson?: string;
  contactDesignation?: string;
  customerName?: string;
  email?: string;
  phone?: string;
  alternatePhone?: string;
  address?: string;
  companyName?: string;
  customerId?: string;
  source?: LeadSource;
  priority?: string;
  gstin?: string;
  assigneeId?: string;
  notes?: string;
  attendedById?: string;
  result?: string;
  resultReason?: string;
  officeRemarks?: string;
  customerType?: string;
  advancePayment?: string;
  orderType?: string;
};

function draftDisplayName(input: LeadDraftUpsertInput) {
  return (
    input.contactPerson?.trim() ||
    input.customerName?.trim() ||
    input.companyName?.trim() ||
    "Incomplete draft"
  );
}

function parseOptionalDate(value?: string | null) {
  if (!value?.trim()) return null;
  const parsed = new Date(value.trim());
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function clearReminderState() {
  return {
    draftReminderCount: 0,
    draftReminder1At: null as Date | null,
    draftReminder2At: null as Date | null,
    draftEscalatedAt: null as Date | null,
    draftEscalatedToUserId: null as string | null,
    draftEscalatedToEmployeeId: null as string | null,
  };
}

async function assertDraftOwned(
  tx: Tx,
  draftId: string,
  session: SessionUser,
  plantIds: string[],
) {
  const draft = await tx.lead.findFirst({
    where: {
      id: draftId,
      createdById: session.userId,
      plantId: { in: plantIds },
      deletedAt: null,
      status: "DRAFT",
    },
  });
  if (!draft) throw new AppError(404, "NOT_FOUND", "Draft lead not found.");
  if (draft.createdById !== session.userId) {
    throw new AppError(403, "FORBIDDEN", "You can only update your own draft leads.");
  }
  return draft;
}

export async function upsertLeadDraft(
  session: SessionUser,
  input: LeadDraftUpsertInput,
  key: string | null,
) {
  allow(session, "lead.manage");
  const plantId = primaryPlant(session);
  const plantIds = await plantIdsForSession(session);
  const now = new Date();
  const meaningful = input.meaningfulChange !== false;

  return runCommand({
    userId: session.userId,
    route: "lead.draft.upsert",
    key,
    run: async (tx) => {
      if (input.attendedById) {
        const emp = await tx.employee.findFirst({ where: { id: input.attendedById, plantId } });
        if (!emp) throw new AppError(400, "VALIDATION", "Attended by employee not found.");
      }

      const phone = input.phone?.trim() || "pending";
      const customerName = draftDisplayName(input);
      const source = (input.source?.trim() || "PHONE") as LeadSource;
      const priority = normalizeLeadPriority(input.priority);
      const header = {
        customerName,
        email: input.email?.trim() || null,
        alternatePhone: input.alternatePhone?.trim() || null,
        ...leadIdentityPatch({
          phone,
          email: input.email,
          gstin: input.gstin,
        }),
        companyName: input.companyName?.trim() || null,
        customerId: input.customerId || null,
        source,
        orderType: normalizeLeadOrderType(input.orderType),
        priority,
        assigneeId: session.employeeId,
        notes: input.notes?.trim() || null,
        queryDate: parseOptionalDate(input.queryDate),
        queryTime: (() => {
          if (!input.queryTime?.trim()) return null;
          const raw = input.queryTime.includes("T")
            ? input.queryTime
            : `${input.queryDate ?? now.toISOString().slice(0, 10)}T${input.queryTime}`;
          return parseOptionalDate(raw);
        })(),
        contactPerson: input.contactPerson?.trim() || null,
        contactDesignation: input.contactDesignation?.trim() || null,
        address: input.address?.trim() || null,
        attendedById: input.attendedById || null,
        officeRemarks: input.officeRemarks?.trim() || null,
        customerType:
          (input.customerType ?? "").trim().toUpperCase() === "CASH" ? "CASH" : "CREDIT",
        advancePayment:
          (input.customerType ?? "").trim().toUpperCase() === "CASH"
            ? input.advancePayment?.trim() || "0"
            : "0",
        result: input.result || "PENDING",
        resultReason: input.resultReason?.trim() || null,
        draftFormSnapshot: input.formSnapshot as Prisma.InputJsonValue,
        draftAutosavedAt: now,
      };

      if (input.draftId) {
        const existing = await assertDraftOwned(tx, input.draftId, session, plantIds);
        const updated = await tx.lead.updateMany({
          where: { id: existing.id, createdById: session.userId, deletedAt: null, status: "DRAFT" },
          data: {
            ...header,
            lastActivityAt: meaningful ? now : existing.lastActivityAt,
            ...(meaningful
              ? {
                  lastMeaningfulActivityAt: now,
                  ...clearReminderState(),
                }
              : {}),
          },
        });
        if (!updated.count) throw new AppError(409, "CONFLICT", "Draft is no longer active.");
        return {
          id: existing.id,
          leadNumber: existing.leadNumber,
          created: false,
          meaningfulChange: meaningful,
          autosavedAt: now.toISOString(),
        };
      }

      const leadNumber = await nextNumber(tx, plantId, "LD");
      const id = uuidv7();
      await tx.lead.create({
        data: {
          id,
          plantId,
          leadNumber,
          status: "DRAFT",
          createdById: session.userId,
          lastActivityAt: now,
          lastMeaningfulActivityAt: now,
          ...header,
          ...clearReminderState(),
        },
      });
      await recordLeadStatus(tx, id, session.userId, null, "DRAFT", "Lead draft autosaved", {
        skipLeadUpdate: true,
      });
      await addLeadActivity(tx, {
        leadId: id,
        userId: session.userId,
        activityType: "draft_created",
        description: "Incomplete lead autosaved as draft.",
        skipLeadUpdate: true,
      });
      await audit(tx, {
        userId: session.userId,
        action: "lead.draft.create",
        resource: "lead",
        resourceId: id,
      });
      return {
        id,
        leadNumber,
        created: true,
        meaningfulChange: true,
        autosavedAt: now.toISOString(),
      };
    },
  });
}

export async function listMyLeadDrafts(session: SessionUser) {
  allow(session, "lead.manage");
  const plantIds = await plantIdsForSession(session);
  const rows = await prisma.lead.findMany({
    where: {
      plantId: { in: plantIds },
      deletedAt: null,
      status: "DRAFT",
      createdById: session.userId,
    },
    orderBy: [{ draftAutosavedAt: "desc" }, { updatedAt: "desc" }],
    select: {
      id: true,
      leadNumber: true,
      customerName: true,
      companyName: true,
      phone: true,
      draftAutosavedAt: true,
      lastMeaningfulActivityAt: true,
      draftReminderCount: true,
      createdAt: true,
    },
  });
  return rows.map((row) => ({
    id: row.id,
    leadNumber: row.leadNumber,
    customerName: row.customerName,
    companyName: row.companyName,
    phone: row.phone === "pending" ? "" : row.phone,
    draftAutosavedAt: row.draftAutosavedAt?.toISOString() ?? null,
    lastMeaningfulActivityAt: row.lastMeaningfulActivityAt?.toISOString() ?? null,
    draftReminderCount: row.draftReminderCount,
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function listMyDiscardedLeadDrafts(session: SessionUser, page: number, filters: {
  q?: string; source?: string; assigneeId?: string; productId?: string;
}) {
  allow(session, "lead.manage");
  const plantIds = await plantIdsForSession(session);
  const pageSize = 20;
  const q = filters.q?.trim();
  const where: Prisma.LeadWhereInput = {
    plantId: { in: plantIds }, deletedAt: null, status: "DISCARDED",
    ...(session.roles.has("admin") ? {} : { createdById: session.userId }),
    ...await leadProductFilter(plantIds, filters.productId),
    source: filters.source || undefined, assigneeId: filters.assigneeId || undefined,
    OR: q ? [
      { leadNumber: { contains: q, mode: "insensitive" } },
      { customerName: { contains: q, mode: "insensitive" } },
      { companyName: { contains: q, mode: "insensitive" } },
      { phone: { contains: q } },
      { email: { contains: q, mode: "insensitive" } },
    ] : undefined,
  };
  const [total, rows] = await Promise.all([prisma.lead.count({ where }), prisma.lead.findMany({
    where,
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * pageSize,
    take: pageSize,
    select: {
      id: true, leadNumber: true, customerName: true, companyName: true, updatedAt: true,
      statusHistory: {
        where: { newStatus: "DISCARDED" },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { createdAt: true, changedBy: { select: { name: true, email: true } } },
      },
    },
  })]);
  const drafts = rows.map((row) => {
    const event = row.statusHistory[0];
    return {
      id: row.id,
      leadNumber: row.leadNumber,
      customerName: row.customerName,
      companyName: row.companyName,
      discardedAt: event?.createdAt?.toISOString() ?? row.updatedAt.toISOString(),
      discardedBy: event?.changedBy.name || event?.changedBy.email || "Unknown user",
    };
  });
  return { page, pageSize, total, rows: drafts };
}

export async function getLeadDraft(session: SessionUser, draftId: string) {
  allow(session, "lead.manage");
  const plantIds = await plantIdsForSession(session);
  const draft = await prisma.lead.findFirst({
    where: {
      id: draftId,
      ...(session.roles.has("admin") ? {} : { createdById: session.userId }),
      plantId: { in: plantIds },
      deletedAt: null,
      status: "DRAFT",
    },
    select: {
      id: true,
      leadNumber: true,
      createdById: true,
      draftFormSnapshot: true,
      draftAutosavedAt: true,
      lastMeaningfulActivityAt: true,
      draftReminderCount: true,
      customerName: true,
      companyName: true,
      phone: true,
    },
  });
  if (!draft) throw new AppError(404, "NOT_FOUND", "Draft lead not found.");

  return {
    id: draft.id,
    leadNumber: draft.leadNumber,
    isOwner: draft.createdById === session.userId,
    formSnapshot: (draft.draftFormSnapshot as Record<string, unknown> | null) ?? {},
    draftAutosavedAt: draft.draftAutosavedAt?.toISOString() ?? null,
    lastMeaningfulActivityAt: draft.lastMeaningfulActivityAt?.toISOString() ?? null,
    draftReminderCount: draft.draftReminderCount,
    customerName: draft.customerName,
    companyName: draft.companyName,
    phone: draft.phone === "pending" ? "" : draft.phone,
  };
}

export async function discardLeadDraft(session: SessionUser, draftId: string, key: string | null) {
  allow(session, "lead.manage");
  const plantIds = await plantIdsForSession(session);
  return runCommand({
    userId: session.userId,
    route: "lead.draft.discard",
    key,
    run: async (tx) => {
      const draft = await assertDraftOwned(tx, draftId, session, plantIds);
      const discarded = await tx.lead.updateMany({
        where: { id: draft.id, createdById: session.userId, deletedAt: null, status: "DRAFT" },
        data: { status: "DISCARDED", lastActivityAt: new Date() },
      });
      if (!discarded.count) throw new AppError(409, "CONFLICT", "Draft is no longer active.");
      await recordLeadStatus(tx, draft.id, session.userId, "DRAFT", "DISCARDED", "Draft lead discarded", {
        skipLeadUpdate: true,
      });
      await addLeadActivity(tx, {
        leadId: draft.id,
        userId: session.userId,
        activityType: "draft_discarded",
        description: "Draft lead discarded.",
        skipLeadUpdate: true,
      });
      await audit(tx, {
        userId: session.userId,
        action: "lead.draft.discard",
        resource: "lead",
        resourceId: draft.id,
        reason: "Draft lead discarded",
        payload: { status: "DISCARDED" },
      });
      return { id: draft.id };
    },
  });
}

/** Clear reminder/escalation markers when a draft is published to NEW. */
export function draftPublishClearFields() {
  return {
    draftFormSnapshot: Prisma.DbNull,
    draftAutosavedAt: null as Date | null,
    lastMeaningfulActivityAt: null as Date | null,
    ...clearReminderState(),
  };
}
