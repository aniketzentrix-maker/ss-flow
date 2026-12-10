import type { Prisma } from "@prisma/client";
import type { SessionUser } from "@/lib/auth/session";
import { isAdminSession } from "@/lib/rbac/authz";
import { resolveDraftEscalationTarget } from "@/modules/leads/draft-supervisor";

type Tx = Prisma.TransactionClient;

export type QuotationPricingApproverContext = {
  plantId: string;
  createdById: string;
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

/** Admin or the creator/requester's reporting senior may approve offer pricing. */
export async function sessionCanApproveQuotationPricing(
  tx: Tx,
  session: SessionUser,
  quote: QuotationPricingApproverContext,
): Promise<boolean> {
  if (isAdminSession(session)) return true;
  if (session.userId === quote.createdById) return false;
  const forCreator = await resolveQuotationPricingApprover(tx, quote);
  if (forCreator?.userId && forCreator.userId === session.userId) return true;
  // Direct check: creator employee reports to this session's employee/user.
  const creatorEmp = await findEmployeeForUser(tx, quote.createdById, quote.plantId);
  if (!creatorEmp?.supervisorId) return false;
  const senior = await tx.employee.findFirst({
    where: { id: creatorEmp.supervisorId, deletedAt: null },
    select: { userId: true, email: true },
  });
  if (senior?.userId && senior.userId === session.userId) return true;
  const email = senior?.email?.trim().toLowerCase();
  if (!email) return false;
  const byEmail = await tx.user.findFirst({
    where: { id: session.userId, email, disabledAt: null, deletedAt: null },
    select: { id: true },
  });
  return Boolean(byEmail);
}
