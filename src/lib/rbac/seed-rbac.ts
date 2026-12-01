import { prisma } from "@/db";
import { uuidv7 } from "@/lib/ids";
import { PERMISSION_CATALOG, ROLE_PERMISSION_MAP, SYSTEM_ROLE_CODES } from "@/lib/rbac/permission-catalog";
import { ROLE_LABELS } from "@/lib/permissions";

export async function seedRbacCatalog() {
  const permissionIds = new Map<string, string>();

  for (const perm of PERMISSION_CATALOG) {
    const row = await prisma.permission.upsert({
      where: { code: perm.code },
      update: { name: perm.name, module: perm.module, description: perm.description ?? null },
      create: {
        id: uuidv7(),
        code: perm.code,
        name: perm.name,
        module: perm.module,
        description: perm.description ?? null,
      },
    });
    permissionIds.set(perm.code, row.id);
  }

  for (const code of SYSTEM_ROLE_CODES) {
    const roleLabel = ROLE_LABELS[code] ?? code;
    const role = await prisma.role.upsert({
      where: { code },
      update: { name: roleLabel, isSystem: true, isActive: true },
      create: {
        id: uuidv7(),
        code,
        name: roleLabel,
        description: `System role: ${roleLabel}`,
        isSystem: true,
        isActive: true,
      },
    });

    const codes = ROLE_PERMISSION_MAP[code] ?? [];
    const keepIds = [
      ...new Set(
        codes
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
    } else {
      await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });
    }
  }
}

export async function seedDefaultDesignations(plantId: string) {
  const samples: { code: string; name: string; description: string }[] = [
    { code: "director", name: "Director", description: "Board / company director" },
    { code: "general-manager", name: "General Manager", description: "Overall business operations" },
    { code: "senior-manager", name: "Senior Manager", description: "Senior leadership for a function" },
    { code: "manager", name: "Manager", description: "Functional manager" },
    { code: "assistant-manager", name: "Assistant Manager", description: "Supports functional manager" },
    { code: "supervisor", name: "Supervisor", description: "Team and shop-floor supervision" },
    { code: "production-manager", name: "Production Manager", description: "Overall production planning and execution" },
    { code: "factory-manager", name: "Factory Manager", description: "Factory operations and workforce" },
    { code: "production-supervisor", name: "Production Supervisor", description: "Shop-floor supervision" },
    { code: "machine-operator", name: "Machine Operator", description: "Runs production machines" },
    { code: "purchase-manager", name: "Purchase Manager", description: "Procurement leadership" },
    { code: "purchase-executive", name: "Purchase Executive", description: "PO processing and supplier coordination" },
    { code: "sales-executive", name: "Sales Executive", description: "Customer orders and follow-up" },
    { code: "accountant", name: "Accountant", description: "Finance and costing support" },
    { code: "store-in-charge", name: "Store In-charge", description: "Stores and inventory ownership" },
    { code: "storekeeper", name: "Storekeeper", description: "Stores and inventory handling" },
    { code: "quality-inspector", name: "Quality Inspector", description: "Incoming and in-process QC" },
    { code: "employee", name: "Employee", description: "General staff designation" },
  ];
  for (const item of samples) {
    await prisma.designation.upsert({
      where: { plantId_code: { plantId, code: item.code } },
      update: { name: item.name, description: item.description, isActive: true },
      create: {
        id: uuidv7(),
        plantId,
        code: item.code,
        name: item.name,
        description: item.description,
        isActive: true,
      },
    });
  }
}
