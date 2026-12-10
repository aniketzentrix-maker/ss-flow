import { prisma } from "@/db";
import { uuidv7 } from "@/lib/ids";
import { LEAD_WORKFLOW_PERMISSIONS } from "@/lib/rbac/permission-catalog";

/**
 * Job roles shown on Employee create/edit (single dropdown).
 * Permissions for login are derived from these roles.
 */
export const EMPLOYEE_JOB_ROLE_CODES = [
  "manager",
  "accountant",
  "customer-relationship-manager",
  "laser-designer",
] as const;

export type EmployeeJobRoleCode = (typeof EMPLOYEE_JOB_ROLE_CODES)[number];

export const EMPLOYEE_JOB_ROLE_LABELS: Record<EmployeeJobRoleCode, string> = {
  manager: "Manager",
  accountant: "Accountant",
  "customer-relationship-manager": "Customer Relationship Manager",
  "laser-designer": "Laser Designer",
};

/** Permission sets for each employee job role. */
export const EMPLOYEE_JOB_ROLE_PERMISSIONS: Record<EmployeeJobRoleCode, readonly string[]> = {
  manager: [
    "dashboard.view",
    "sales.view",
    "sales.manage",
    "sales.approve",
    "purchase.view",
    "purchase.manage",
    "purchase.approve",
    "inventory.view",
    "inventory.move",
    "inventory.receive",
    "production.view",
    "production.manage",
    "job.assign",
    "job.approve",
    "employee.view",
    "employee.manage",
    "report.view",
    "report.export",
    "user.manage",
    "machine.manage",
    "qc.decide",
    "dispatch.manage",
    "material.request.review",
    "supplier.view",
    "supplier.manage",
    "customer.view",
    ...LEAD_WORKFLOW_PERMISSIONS,
  ],
  accountant: [
    "dashboard.view",
    "sales.view",
    "purchase.view",
    "inventory.view",
    "report.view",
    "report.export",
    "customer.view",
    "lead.view",
  ],
  "customer-relationship-manager": [
    "dashboard.view",
    "sales.view",
    "sales.manage",
    "sales.submit",
    "report.view",
    "customer.view",
    ...LEAD_WORKFLOW_PERMISSIONS,
  ],
  "laser-designer": [
    "dashboard.view",
    "job.execute",
    "inventory.view",
    "production.view",
    "material.request",
    "lead.view",
    "customer.view",
  ],
};

export function isEmployeeJobRoleCode(code: string): code is EmployeeJobRoleCode {
  return (EMPLOYEE_JOB_ROLE_CODES as readonly string[]).includes(code);
}

/** Upsert the four job roles + permissions so create/edit dropdown always works. */
export async function ensureEmployeeJobRoles() {
  const permissionRows = await prisma.permission.findMany({ select: { id: true, code: true } });
  const permissionIds = new Map(permissionRows.map((row) => [row.code, row.id]));

  const roles: { id: string; code: string; name: string }[] = [];
  for (const code of EMPLOYEE_JOB_ROLE_CODES) {
    const name = EMPLOYEE_JOB_ROLE_LABELS[code];
    const role = await prisma.role.upsert({
      where: { code },
      update: { name, isSystem: true, isActive: true },
      create: {
        id: uuidv7(),
        code,
        name,
        description: `Employee job role: ${name}`,
        isSystem: true,
        isActive: true,
      },
      select: { id: true, code: true, name: true },
    });

    const keepIds = [
      ...new Set(
        (EMPLOYEE_JOB_ROLE_PERMISSIONS[code] ?? [])
          .map((permissionCode) => permissionIds.get(permissionCode))
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    if (keepIds.length) {
      await prisma.rolePermission.createMany({
        data: keepIds.map((permissionId) => ({ roleId: role.id, permissionId })),
        skipDuplicates: true,
      });
      await prisma.rolePermission.deleteMany({
        where: { roleId: role.id, permissionId: { notIn: keepIds } },
      });
    }
    roles.push(role);
  }
  return roles;
}
