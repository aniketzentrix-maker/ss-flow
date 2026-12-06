import { cookies } from "next/headers";
import { cache } from "react";
import { prisma } from "@/db";
import { withDbRetry } from "@/lib/db/retry";
import { ACTIVE_ENTITY_PLANT_CODE } from "@/lib/active-entity";
import { permissionsForSession } from "@/lib/rbac/authz";
import { hashSecret } from "../ids";

const COOKIE = "ss_session";
const IDLE_MS = 1000 * 60 * 60 * 2;

export type SessionUser = {
  userId: string;
  email: string;
  name: string;
  employeeId: string | null;
  plantIds: string[];
  permissions: Set<string>;
  roles: Set<string>;
};

/**
 * Request-scoped session load. Layout + page share one DB round-trip per RSC render.
 * Do not use for cross-request caching — permissions stay per-request.
 */
export const getSession = cache(async (): Promise<SessionUser | null> => {
  const started = performance.now();
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  const session = await withDbRetry(() =>
    prisma.session.findUnique({
      where: { tokenHash: hashSecret(token) },
      select: {
        id: true,
        expiresAt: true,
        lastSeenAt: true,
        user: {
          select: {
            id: true,
            email: true,
            name: true,
            disabledAt: true,
            deletedAt: true,
            employee: { select: { id: true } },
            plantAccess: {
              select: { plantId: true, plant: { select: { code: true } } },
            },
            userRoles: {
              select: {
                role: {
                  select: {
                    code: true,
                    permissions: { select: { permission: { select: { code: true } } } },
                  },
                },
              },
            },
            userPermissions: { select: { permission: { select: { code: true } } } },
          },
        },
      },
    }),
  );
  if (!session || session.user.disabledAt || session.user.deletedAt) return null;
  const now = Date.now();
  if (session.expiresAt.getTime() < now || now - session.lastSeenAt.getTime() > IDLE_MS) {
    await withDbRetry(() => prisma.session.delete({ where: { id: session.id } })).catch(
      () => undefined,
    );
    return null;
  }
  if (now - session.lastSeenAt.getTime() > 1000 * 60 * 5) {
    // Do not block the request on idle heartbeat — Neon RTT would add seconds.
    void withDbRetry(() =>
      prisma.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date() } }),
    ).catch(() => undefined);
  }
  const roles = new Set(session.user.userRoles.map((link) => link.role.code));
  const fromRoles: string[] = [];
  for (const link of session.user.userRoles) {
    for (const item of link.role.permissions) fromRoles.push(item.permission.code);
  }
  const fromUser = session.user.userPermissions.map((item) => item.permission.code);
  const permissions = permissionsForSession(roles, fromUser.length ? fromUser : fromRoles);
  const activeEntityPlant = session.user.plantAccess.find(
    (row) => row.plant.code === ACTIVE_ENTITY_PLANT_CODE,
  );
  const result = {
    userId: session.user.id,
    email: session.user.email,
    name: session.user.name,
    employeeId: session.user.employee?.id ?? null,
    // One active entity is used for app data. Plant IDs remain in the schema
    // for existing records and future expansion, but other plants are not
    // included in the current user's operational scope.
    plantIds: activeEntityPlant ? [activeEntityPlant.plantId] : [],
    permissions,
    roles,
  };
  if (process.env.NODE_ENV === "development") {
    console.info(`[perf] getSession: ${Math.round(performance.now() - started)}ms`);
  }
  return result;
});

export function cookieName() {
  return COOKIE;
}
