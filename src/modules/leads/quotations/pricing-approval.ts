import type { Prisma } from "@prisma/client";
import type { SessionUser } from "@/lib/auth/session";
import { isAdminSession } from "@/lib/rbac/authz";
import { resolveDraftEscalationTarget } from "@/modules/leads/draft-supervisor";

type Tx = Prisma.TransactionClient;

export type QuotationPricingApproverContext = {
  id?: string;
  plantId: string;
  createdById: string;
  /** Set when an employee has already requested senior price approval. */
  approvalRequestedById?: string | null;
  pendingApproverUserId?: string | null;
};

async function findEmployeeForUser(tx: Tx, userId: string, plantId?: string) {
  if (plantId) {
    const samePlant = await tx.employee.findFirst({
      where: { userId, plantId, deletedAt: null },
      select: { id: true, name: true, supervisorId: true },
    });
    if (samePlant) return samePlant;
  }
  return tx.employee.findFirst({
    where: { userId, deletedAt: null },
    select: { id: true, name: true, supervisorId: true },
  });
}

async function sessionIsSeniorOfUser(
  tx: Tx,
  session: SessionUser,
  ownerUserId: string,
  plantId: string,
) {
  if (!ownerUserId || ownerUserId === session.userId) return false;

  const ownerEmp = await findEmployeeForUser(tx, ownerUserId, plantId);
  if (!ownerEmp?.supervisorId) return false;

  // Fast path: session employee is the reporting senior.
  if (session.employeeId && ownerEmp.supervisorId === session.employeeId) {
    return true;
  }

  const target = await resolveDraftEscalationTarget(tx, {
    plantId,
    ownerEmployeeId: ownerEmp.id,
    ownerUserId,
    allowPlantFallback: false,
  });
  if (target?.userId && target.userId === session.userId) return true;

  const senior = await tx.employee.findFirst({
    where: { id: ownerEmp.supervisorId, deletedAt: null },
    select: { id: true, userId: true, email: true },
  });
  if (!senior) return false;
  if (session.employeeId && senior.id === session.employeeId) return true;
  if (senior.userId && senior.userId === session.userId) return true;

  const email = senior.email?.trim().toLowerCase();
  if (!email) return false;
  const byEmail = await tx.user.findFirst({
    where: { id: session.userId, email, disabledAt: null, deletedAt: null },
    select: { id: true },
  });
  return Boolean(byEmail);
}

/**
 * Senior (direct supervisor) of the quotation creator / requesting employee.
 * No alphabetical plant fallback — that was routing Neelam → Harish.
 */
export async function resolveQuotationPricingApprover(
  tx: Tx,
  quote: QuotationPricingApproverContext,
  options?: { preferUserId?: string | null },
) {
  const preferUserId = options?.preferUserId?.trim() || null;
  const ownerUserId = preferUserId || quote.createdById;
  const creatorEmployee = await findEmployeeForUser(tx, ownerUserId, quote.plantId);

  return resolveDraftEscalationTarget(tx, {
    plantId: quote.plantId,
    ownerEmployeeId: creatorEmployee?.id ?? null,
    ownerUserId,
    allowPlantFallback: false,
  });
}

/**
 * Explain why price approval could not find a senior (for API error messages).
 */
export async function explainMissingQuotationApprover(
  tx: Tx,
  quote: QuotationPricingApproverContext,
  options?: { preferUserId?: string | null },
) {
  const preferUserId = options?.preferUserId?.trim() || null;
  const ownerUserId = preferUserId || quote.createdById;
  const employee = await findEmployeeForUser(tx, ownerUserId, quote.plantId);
  if (!employee) {
    return "Your login is not linked to an employee record. Ask admin to link your user to an employee, then set Reporting to.";
  }
  if (!employee.supervisorId) {
    return `Employee ${employee.name} has no Reporting to senior yet. Edit the user/employee, tick Vishal (or the correct senior) under Reporting to, and Save.`;
  }

  const senior = await tx.employee.findFirst({
    where: { id: employee.supervisorId, deletedAt: null },
    select: {
      id: true,
      name: true,
      active: true,
      email: true,
      userId: true,
      user: { select: { id: true, name: true, disabledAt: true, email: true } },
    },
  });
  if (!senior) {
    return `Reporting senior on ${employee.name} is missing or deleted. Set Reporting to again and Save.`;
  }
  if (!senior.active) {
    return `${senior.name} is set as Reporting to but is marked inactive. Activate their employee record or choose another senior.`;
  }
  if (!senior.userId || senior.user?.disabledAt) {
    return `${senior.name} is your Reporting to senior but has no active login linked. Open ${senior.name}'s user/employee and ensure their login account is linked, then try again.`;
  }
  return "No reporting senior with login found. Set Reporting to on the employee profile and ensure that senior has an active login.";
}

/**
 * Plant admin may set/send offer prices without the senior approval workflow.
 * Employees still need senior (or admin) approval before send.
 */
export function sessionSkipsQuotationPricingApproval(session: SessionUser) {
  return isAdminSession(session);
}

async function resolvePendingApprovalActors(
  tx: Tx,
  quote: QuotationPricingApproverContext,
): Promise<{ requestedById: string | null; pendingApproverUserId: string | null }> {
  let requestedById = quote.approvalRequestedById?.trim() || null;
  let pendingApproverUserId = quote.pendingApproverUserId?.trim() || null;
  if ((requestedById && pendingApproverUserId) || !quote.id) {
    return { requestedById, pendingApproverUserId };
  }

  // Backfill path for requests made before pendingApproverUserId was stored.
  const event = await tx.auditEvent.findFirst({
    where: {
      action: "quotation.request_approval",
      resource: "quotation",
      resourceId: quote.id,
    },
    orderBy: { createdAt: "desc" },
    select: { userId: true, payload: true },
  });
  if (!event) return { requestedById, pendingApproverUserId };

  requestedById = requestedById || event.userId || null;
  const payload =
    event.payload && typeof event.payload === "object" && !Array.isArray(event.payload)
      ? (event.payload as Record<string, unknown>)
      : {};
  const fromPayload =
    typeof payload.approverUserId === "string" ? payload.approverUserId.trim() : "";
  pendingApproverUserId = pendingApproverUserId || fromPayload || null;
  return { requestedById, pendingApproverUserId };
}

/** Admin, Manager role, pending notified senior, or reporting senior may approve. */
export async function sessionCanApproveQuotationPricing(
  tx: Tx,
  session: SessionUser,
  quote: QuotationPricingApproverContext,
): Promise<boolean> {
  if (isAdminSession(session)) return true;

  const { requestedById, pendingApproverUserId } = await resolvePendingApprovalActors(tx, quote);

  // Exact senior who was notified on "Request approval".
  if (pendingApproverUserId && pendingApproverUserId === session.userId) {
    return true;
  }

  // Manager approves other employees' quotations (not their own draft as self-approval).
  const isOwnDraft = session.userId === quote.createdById && !requestedById;
  const isOwnRequest = Boolean(requestedById && requestedById === session.userId);
  if (session.roles.has("manager") && !isOwnDraft && !isOwnRequest) {
    return true;
  }

  // Reporting senior of the person who requested approval (preferred).
  if (requestedById && (await sessionIsSeniorOfUser(tx, session, requestedById, quote.plantId))) {
    return true;
  }

  // Reporting senior of the quotation creator.
  if (await sessionIsSeniorOfUser(tx, session, quote.createdById, quote.plantId)) {
    return true;
  }

  return false;
}
