import { redirect } from "next/navigation";
import { getSession, type SessionUser } from "@/lib/auth/session";
import { ACTIVE_ENTITY_PLANT_CODE } from "@/lib/active-entity";
import { AppError } from "@/lib/errors";
import { hasPermission } from "@/lib/rbac/authz";
import { isShopEmployee } from "@/lib/permissions";

export async function requireUser() {
  const session = await getSession();
  if (!session) throw new AppError(401, "UNAUTHENTICATED", "Sign in required.");
  return session;
}

export async function requirePermission(code: string) {
  const session = await requireUser();
  if (!hasPermission(session, code)) {
    throw new AppError(403, "FORBIDDEN", "You do not have access to this action.");
  }
  return session;
}

export async function requireAnyPermission(...codes: string[]) {
  const session = await requireUser();
  if (codes.length && !codes.some((code) => hasPermission(session, code))) {
    throw new AppError(403, "FORBIDDEN", "You do not have access to this action.");
  }
  return session;
}

export async function requirePage(permission?: string) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (permission && !hasPermission(session, permission)) redirect("/access-denied");
  return session;
}

export async function requireAnyPage(...permissions: string[]) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (permissions.length && !permissions.some((code) => hasPermission(session, code))) {
    redirect("/access-denied");
  }
  return session;
}

export function assertPlant(session: SessionUser, plantId: string) {
  if (!session.plantIds.includes(plantId)) {
    throw new AppError(
      403,
      "FORBIDDEN",
      `This plant is outside your access. Only ${ACTIVE_ENTITY_PLANT_CODE} is active.`,
    );
  }
}

/** Plant scope for list/detail queries — always the single active entity. */
export async function plantIdsForSession(session: SessionUser) {
  return session.plantIds.slice(0, 1);
}

export function primaryPlant(session: SessionUser) {
  const plantId = session.plantIds[0];
  if (!plantId) {
    throw new AppError(
      403,
      "FORBIDDEN",
      `No active plant assigned. Ensure user access includes ${ACTIVE_ENTITY_PLANT_CODE}.`,
    );
  }
  return plantId;
}

export function homeFor(session: SessionUser) {
  if (isShopEmployee(session.roles, session.permissions, session.employeeId)) {
    if (session.permissions.has("job.execute") || session.permissions.has("dashboard.view")) return "/shop";
    if (session.permissions.has("material.request")) return "/shop/requests";
    return "/shop";
  }
  if (session.permissions.has("job.execute") && !session.permissions.has("job.assign")) return "/shop";
  if (session.permissions.has("dashboard.view")) return "/dashboard";
  if (session.permissions.has("job.execute")) return "/shop";
  if (session.permissions.has("qc.decide")) return "/shop/qc";
  return "/access-denied";
}
