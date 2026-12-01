import { prisma } from "@/db";
import { ADMIN_ROLE_CODE } from "@/lib/rbac/authz";

export type QuotationParty = {
  name: string;
  phone: string | null;
};

type CreatedByLike = {
  id: string;
  name: string;
  phone?: string | null;
  employee?: { name: string; phone: string | null } | null;
} | null | undefined;

function partyFromUser(user: CreatedByLike): QuotationParty | null {
  if (!user) return null;
  const name = user.employee?.name?.trim() || user.name?.trim() || "";
  if (!name) return null;
  // Prefer login user phone, fall back to linked employee phone.
  const phone = user.phone?.trim() || user.employee?.phone?.trim() || null;
  return { name, phone };
}

/** CRM contact = employee/user who created (and typically sent) the quotation. */
export function resolveCrmParty(createdBy: CreatedByLike): QuotationParty | null {
  return partyFromUser(createdBy);
}

/** CRM contact for the user currently logged into the desk (preferred for customer PDFs). */
export async function resolveCrmPartyForUserId(userId: string): Promise<QuotationParty | null> {
  const user = await prisma.user.findFirst({
    where: { id: userId, disabledAt: null, deletedAt: null },
    select: {
      id: true,
      name: true,
      phone: true,
      employee: { select: { name: true, phone: true } },
    },
  });
  return partyFromUser(user);
}

/**
 * Plant Head = active plant administrator for the quotation plant
 * (admin role + plant access / employee at that plant).
 */
export async function resolvePlantHeadParty(plantId: string): Promise<QuotationParty | null> {
  const admin = await prisma.user.findFirst({
    where: {
      disabledAt: null,
      deletedAt: null,
      userRoles: { some: { role: { code: ADMIN_ROLE_CODE } } },
      OR: [
        { plantAccess: { some: { plantId } } },
        { employee: { plantId, active: true, deletedAt: null } },
      ],
    },
    select: {
      id: true,
      name: true,
      phone: true,
      employee: { select: { name: true, phone: true, plantId: true } },
    },
    orderBy: [{ createdAt: "asc" }],
  });

  if (!admin) {
    // Fallback: any active employee designated as admin-like head at the plant.
    const employee = await prisma.employee.findFirst({
      where: {
        plantId,
        active: true,
        deletedAt: null,
        OR: [
          { designation: { contains: "admin", mode: "insensitive" } },
          { designation: { contains: "head", mode: "insensitive" } },
          { designation: { contains: "manager", mode: "insensitive" } },
        ],
      },
      select: { name: true, phone: true },
      orderBy: { createdAt: "asc" },
    });
    if (!employee?.name?.trim()) return null;
    return { name: employee.name.trim(), phone: employee.phone?.trim() || null };
  }

  return partyFromUser(admin);
}
