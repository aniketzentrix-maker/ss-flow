import { prisma } from "@/db";
import { withDbRetry } from "@/lib/db/retry";

export type LoginAccount = {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  disabledAt: Date | null;
  employeeId: string | null;
  roles: string[];
  userPermissionCodes: string[];
  rolePermissionCodes: string[];
  plantIds: string[];
};

type LoginAccountRow = {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  disabledAt: Date | null;
  employeeId: string | null;
  roles: unknown;
  userPermissionCodes: unknown;
  rolePermissionCodes: unknown;
  plantIds: unknown;
};

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function mapRow(row: LoginAccountRow): LoginAccount {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    passwordHash: row.passwordHash,
    disabledAt: row.disabledAt,
    employeeId: row.employeeId,
    roles: asStringArray(row.roles),
    userPermissionCodes: asStringArray(row.userPermissionCodes),
    rolePermissionCodes: asStringArray(row.rolePermissionCodes),
    plantIds: asStringArray(row.plantIds),
  };
}

/**
 * One round-trip login payload. Prisma nested `include` issues ~8 sequential
 * queries (~500–700ms RTT each to Neon); this collapses auth + RBAC into one SQL.
 */
export async function findLoginAccountByEmail(email: string): Promise<LoginAccount | null> {
  const rows = await withDbRetry(() =>
    prisma.$queryRaw<LoginAccountRow[]>`
      SELECT
        u.id,
        u.email,
        u.name,
        u.password_hash AS "passwordHash",
        u.disabled_at AS "disabledAt",
        e.id AS "employeeId",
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
            SELECT json_agg(upa.plant_id)
            FROM ss_flow.user_plant_access upa
            WHERE upa.user_id = u.id
          ),
          '[]'::json
        ) AS "plantIds"
      FROM ss_flow.users u
      LEFT JOIN ss_flow.employees e ON e.user_id = u.id
      WHERE u.email = ${email}
      LIMIT 1
    `,
  );
  const row = rows[0];
  return row ? mapRow(row) : null;
}

export async function findLoginAccountByEmployeeCode(
  code: string,
): Promise<LoginAccount | null> {
  const rows = await withDbRetry(() =>
    prisma.$queryRaw<LoginAccountRow[]>`
      SELECT
        u.id,
        u.email,
        u.name,
        u.password_hash AS "passwordHash",
        u.disabled_at AS "disabledAt",
        e.id AS "employeeId",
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
            SELECT json_agg(upa.plant_id)
            FROM ss_flow.user_plant_access upa
            WHERE upa.user_id = u.id
          ),
          '[]'::json
        ) AS "plantIds"
      FROM ss_flow.employees e
      JOIN ss_flow.users u ON u.id = e.user_id
      WHERE lower(e.code) = lower(${code})
        AND e.user_id IS NOT NULL
      LIMIT 1
    `,
  );
  const row = rows[0];
  return row ? mapRow(row) : null;
}
