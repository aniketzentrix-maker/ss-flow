import { prisma } from "@/db";
import { uuidv7 } from "@/lib/ids";

/**
 * Built-in role labels shown on Employee create/edit.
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

export function isEmployeeJobRoleCode(code: string): code is EmployeeJobRoleCode {
  return (EMPLOYEE_JOB_ROLE_CODES as readonly string[]).includes(code);
}

/** Upsert built-in role labels so the create/edit dropdown always has options. */
export async function ensureEmployeeJobRoles() {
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

    roles.push(role);
  }
  return roles;
}
