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
  hasReceivedLeads?: boolean;
  transfersOnly?: boolean;
  roles: Set<string>;
};

type SessionRow = {
  id: string;
  expiresAt: Date;
  lastSeenAt: Date;
  userId: string;
  email: string;
  name: string;
  disabledAt: Date | null;
  deletedAt: Date | null;
  employeeId: string | null;
  hasReceivedLeads: boolean;
  roles: unknown;
  userPermissionCodes: unknown;
  rolePermissionCodes: unknown;
  plantRows: unknown;
};

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

type PlantRow = { plantId: string; code: string };

function asPlantRows(value: unknown): PlantRow[] {
  if (!Array.isArray(value)) return [];
  const rows: PlantRow[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const plantId = (item as { plantId?: unknown }).plantId;
    const code = (item as { code?: unknown }).code;
    if (typeof plantId === "string" && typeof code === "string") {
      rows.push({ plantId, code });
    }
  }
  return rows;
}

/**
 * Request-scoped session load. Layout + page share one DB round-trip per RSC render.
 * Do not use for cross-request caching — permissions stay per-request.
 *
 * Uses a single SQL statement: Prisma nested selects otherwise fire ~8 sequential
 * Neon round-trips (~500–700ms each).
 */
export const getSession = cache(async (): Promise<SessionUser | null> => {
  const started = performance.now();
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  const tokenHash = hashSecret(token);

  const rows = await withDbRetry(() =>
    prisma.$queryRaw<SessionRow[]>`
      SELECT
        s.id,
        s.expires_at AS "expiresAt",
        s.last_seen_at AS "lastSeenAt",
        u.id AS "userId",
        u.email,
        u.name,
        u.disabled_at AS "disabledAt",
        u.deleted_at AS "deletedAt",
        e.id AS "employeeId",
        EXISTS (
          SELECT 1 FROM ss_flow.lead_transfers lt
          JOIN ss_flow.leads l ON l.id = lt.lead_id
          WHERE lt.user_id = u.id AND l.deleted_at IS NULL AND l.plant_id = e.plant_id
            AND e.active AND e.login_enabled AND e.deleted_at IS NULL
        ) AS "hasReceivedLeads",
        COALESCE(
          (
            SELECT json_agg(r.code)
            FROM ss_flow.user_roles ur
            JOIN ss_flow.roles r ON r.id = ur.role_id
            WHERE ur.user_id = u.id
          ),
          '[]'::json
        ) AS roles,
        COALESCE(
          (
            SELECT json_agg(p.code)
            FROM ss_flow.user_permissions up
            JOIN ss_flow.permissions p ON p.id = up.permission_id
            WHERE up.user_id = u.id
          ),
          '[]'::json
        ) AS "userPermissionCodes",
        COALESCE(
          (
            SELECT json_agg(DISTINCT p.code)
            FROM ss_flow.user_roles ur
            JOIN ss_flow.role_permissions rp ON rp.role_id = ur.role_id
            JOIN ss_flow.permissions p ON p.id = rp.permission_id
            WHERE ur.user_id = u.id
          ),
          '[]'::json
        ) AS "rolePermissionCodes",
        COALESCE(
          (
            SELECT json_agg(json_build_object('plantId', upa.plant_id, 'code', pl.code))
            FROM ss_flow.user_plant_access upa
            JOIN ss_flow.plants pl ON pl.id = upa.plant_id
            WHERE upa.user_id = u.id
          ),
          '[]'::json
        ) AS "plantRows"
      FROM ss_flow.sessions s
      JOIN ss_flow.users u ON u.id = s.user_id
      LEFT JOIN ss_flow.employees e ON e.user_id = u.id
      WHERE s.token_hash = ${tokenHash}
      LIMIT 1
    `,
  );

  const session = rows[0];
  if (!session || session.disabledAt || session.deletedAt) return null;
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

  const roles = new Set(asStringArray(session.roles));
  const fromUser = asStringArray(session.userPermissionCodes);
  const fromRoles = asStringArray(session.rolePermissionCodes);
  const permissions = permissionsForSession(roles, fromUser.length ? fromUser : fromRoles);
  const activeEntityPlant = asPlantRows(session.plantRows).find(
    (row) => row.code === ACTIVE_ENTITY_PLANT_CODE,
  );
  const transfersOnly = session.hasReceivedLeads && !permissions.has("lead.view");
  if (transfersOnly) permissions.add("lead.view");
  const result = {
    hasReceivedLeads: session.hasReceivedLeads,
    transfersOnly,
    userId: session.userId,
    email: session.email,
    name: session.name,
    employeeId: session.employeeId,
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
