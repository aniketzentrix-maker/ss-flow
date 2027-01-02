import { PERMISSION_CATALOG, ROLE_PERMISSION_MAP } from "@/lib/rbac/permission-catalog";

export const PERMISSIONS = PERMISSION_CATALOG.map((p) => [p.code, p.name] as const);

/** @deprecated Use ROLE_PERMISSION_MAP from permission-catalog for seeding. */
export const LEGACY_PERMISSIONS = [
  ["dashboard.view", "View dashboard"],
  ["plant.manage", "Manage plant setup"],
  ["user.manage", "Manage login users and roles"],
  ["employee.manage", "Manage employees"],
  ["sales.view", "View sales orders"],
  ["sales.manage", "Create and edit sales orders"],
  ["sales.approve", "Approve sales orders"],
  ["purchase.manage", "Manage purchasing"],
  ["purchase.approve", "Approve purchase orders"],
  ["inventory.view", "View inventory"],
  ["inventory.move", "Issue, transfer and adjust stock"],
  ["material.request", "Raise material shortage requests"],
  ["material.request.review", "Review material requests"],
  ["qc.decide", "Decide inspections"],
  ["production.manage", "Manage production"],
  ["job.assign", "Assign jobs"],
  ["job.execute", "Execute assigned jobs"],
  ["job.approve", "Approve jobs"],
  ["machine.manage", "Manage machines"],
  ["dispatch.manage", "Dispatch finished goods"],
  ["report.view", "View reports"],
] as const;

void LEGACY_PERMISSIONS;

/** Primary business roles requested for SteelFlow desk access. */
export const APP_USER_ROLE_CODES = ["admin", "manager", "employee", "customer", "supplier"] as const;
export type AppUserRoleCode = (typeof APP_USER_ROLE_CODES)[number];

export const ROLE_LABELS: Record<string, string> = {
  admin: "Admin",
  manager: "Manager",
  employee: "Employee",
  customer: "Customer",
  supplier: "Supplier",
  sales: "Sales",
  purchase: "Purchase",
  supervisor: "Supervisor",
  operator: "Operator",
  qc: "Quality",
  accountant: "Accountant",
  "customer-relationship-manager": "Customer Relationship Manager",
  "laser-designer": "Laser Designer",
};

export const ROLE_PERMISSIONS: Record<string, string[]> = {
  ...ROLE_PERMISSION_MAP,
  admin: [...ROLE_PERMISSION_MAP.admin],
};

/** Sidebar href allowlists per role (admin uses full permission filter). Legacy roles omit entries. */
export const ROLE_NAV_HREFS: Record<string, readonly string[] | "*"> = {
  admin: "*",
  manager: [
    "/dashboard",
    "/inventory",
    "/inventory/price-books",
    "/inventory/quotes",
    "/inventory/invoices",
    "/inventory/recurring-invoices",
    "/suppliers",
    "/sales",
    "/leads",
    "/users",
    "/employees",
    "/roles",
    "/settings",
    "/products",
    "/purchase-orders",
    "/requisitions",
    "/receipts",
    "/production",
    "/jobs",
    "/job-approvals",
    "/quality",
    "/maintenance",
    "/dispatch",
    "/reports",
    "/reports/purchase-orders",
    "/reports/sales-orders",
    "/reports/inventory",
    "/reports/audit-trail",
    "/notifications",
  ],
  employee: ["/shop", "/shop/jobs", "/shop/requests", "/shop/history", "/shop/alerts", "/leads", "/notifications"],
  operator: ["/shop", "/shop/jobs", "/shop/requests", "/shop/history", "/shop/alerts", "/leads", "/notifications"],
  accountant: [
    "/dashboard",
    "/sales",
    "/purchase-orders",
    "/inventory",
    "/inventory/price-books",
    "/inventory/quotes",
    "/inventory/invoices",
    "/inventory/recurring-invoices",
    "/leads",
    "/reports",
    "/reports/purchase-orders",
    "/reports/sales-orders",
    "/reports/inventory",
    "/notifications",
  ],
  "customer-relationship-manager": [
    "/dashboard",
    "/leads",
    "/sales",
    "/inventory/price-books",
    "/inventory/quotes",
    "/inventory/invoices",
    "/inventory/recurring-invoices",
    "/suppliers",
    "/notifications",
  ],
  "laser-designer": [
    "/shop",
    "/shop/jobs",
    "/shop/requests",
    "/shop/history",
    "/shop/alerts",
    "/leads",
    "/notifications",
  ],
  customer: ["/dashboard", "/sales", "/notifications"],
  supplier: ["/dashboard", "/inventory", "/inventory/invoices", "/inventory/price-books", "/inventory/quotes", "/suppliers", "/purchase-orders", "/requisitions", "/notifications"],
};

/** Same sequence as SIDEBAR_BLOCKS (used for search and mobile nav ordering). */
export const deskNav = [
  { href: "/dashboard", label: "Dashboard", permission: "dashboard.view", group: "Overview" },
  { href: "/settings", label: "Settings overview", permission: "plant.manage", group: "Settings" },
  { href: "/roles", label: "Roles", permission: "role.manage", group: "Settings" },
  { href: "/users", label: "Users", permission: "user.manage", group: "Settings" },
  { href: "/employees", label: "Employees", permission: "employee.manage", group: "Settings" },
  { href: "/products", label: "Product Catalog", permission: "plant.manage", group: "Masters" },
  { href: "/inventory/price-books", label: "Price Books", permission: "sales.view", group: "Inventory" },
  { href: "/inventory/quotes", label: "Quotes", permission: "lead.view", group: "Inventory" },
  { href: "/inventory/invoices", label: "Invoices", permission: "sales.view", group: "Inventory" },
  { href: "/inventory/recurring-invoices", label: "Recurring invoices", permission: "sales.view", group: "Inventory" },
  { href: "/suppliers", label: "Vendors", permission: "supplier.view", group: "Inventory" },
  { href: "/leads", label: "Leads", permission: "lead.view", group: "Sales & purchase" },
  { href: "/sales", label: "Sales orders", permission: "sales.view", group: "Sales & purchase" },
  { href: "/purchase-orders", label: "Purchase orders", permission: "purchase.manage", group: "Sales & purchase" },
  { href: "/suppliers", label: "Suppliers", permission: "purchase.manage", group: "Inventory" },
  { href: "/stock-in", label: "Stock In", permission: "inventory.receive", group: "Inventory" },
  { href: "/stock-issue", label: "Stock Issue", permission: "job.assign", group: "Inventory" },
  { href: "/requisitions", label: "Requisitions", permission: "purchase.manage", group: "Sales & purchase" },
  { href: "/inventory", label: "Inventory Overview", permission: "inventory.view", group: "Inventory" },
  { href: "/inventory/inward", label: "Stock In", permission: "purchase.manage", group: "Inventory" },
  { href: "/inventory/register", label: "Stock Register", permission: "inventory.view", group: "Inventory" },
  { href: "/inventory/factories", label: "Stock by Factory", permission: "inventory.view", group: "Inventory" },
  { href: "/inventory/batches", label: "Material Batches", permission: "inventory.view", group: "Inventory" },
  { href: "/inventory/outward", label: "Stock Out", permission: "inventory.move", group: "Inventory" },
  { href: "/inventory/ledger", label: "Stock Movements", permission: "inventory.view", group: "Inventory" },
  { href: "/inventory/qc", label: "QC & Inspection", permission: "inventory.view", group: "Inventory" },
  { href: "/inventory/reservations", label: "Stock Reservations", permission: "inventory.view", group: "Inventory" },
  { href: "/inventory/transfer", label: "Stock Transfers", permission: "inventory.move", group: "Inventory" },
  { href: "/inventory/adjust", label: "Stock Adjustments", permission: "inventory.move", group: "Inventory" },
  { href: "/inventory/alerts", label: "Reorder & Shortage Alerts", permission: "inventory.view", group: "Inventory" },
  { href: "/inventory/reports", label: "Inventory Reports", permission: "inventory.view", group: "Inventory" },
  { href: "/jobs", label: "Job board", permission: "job.assign", group: "Operations" },
  { href: "/job-approvals", label: "Step approvals", permission: "job.approve", group: "Operations" },
  { href: "/production/routing", label: "Production Routing", permission: "plant.manage", group: "Operations" },
  { href: "/production", label: "Production orders", permission: "production.manage", group: "Operations" },
  { href: "/dispatch", label: "Dispatch", permission: "dispatch.manage", group: "Dispatch" },
  { href: "/quality", label: "Inspections", permission: "qc.decide", group: "Quality" },
  { href: "/maintenance", label: "Breakdowns", permission: "machine.manage", group: "Maintenance" },
  { href: "/reports", label: "Reports", permission: "report.view", group: "Reports" },
  { href: "/reports/purchase-orders", label: "Purchase Order Reports", permission: "report.view", group: "Reports" },
  { href: "/reports/sales-orders", label: "Sales Order Reports", permission: "report.view", group: "Reports" },
  { href: "/reports/inventory", label: "Inventory Reports", permission: "report.view", group: "Reports" },
  { href: "/reports/audit-trail", label: "Audit Trail", permission: "report.view", group: "Reports" },
  { href: "/notifications", label: "Notifications", permission: "dashboard.view", group: "Reports" },
  { href: "/tasks", label: "Tasks", permission: "dashboard.view", group: "Activities" },
  { href: "/meetings", label: "Meetings", permission: "dashboard.view", group: "Activities" },
  { href: "/calls", label: "Calls", permission: "dashboard.view", group: "Activities" },
  { href: "/shop", label: "Dashboard", permission: "dashboard.view", group: "Shop floor" },
  { href: "/shop/jobs", label: "Jobs", permission: "job.execute", group: "Shop floor" },
  { href: "/shop/requests", label: "Material", permission: "material.request", group: "Shop floor" },
  { href: "/shop/history", label: "Activity", permission: "job.execute", group: "Shop floor" },
  { href: "/shop/alerts", label: "Notifications", permission: "dashboard.view", group: "Shop floor" },
  { href: "/shop/qc", label: "Inspection queue", permission: "qc.decide", group: "Shop floor" },
];

export function isShopEmployee(roles: Set<string>, permissions: Set<string>, employeeId?: string | null) {
  if (roles.has("admin") || roles.has("manager")) return false;
  if (roles.has("sales") || roles.has("purchase") || roles.has("supervisor") || roles.has("qc")) return false;
  if (roles.has("accountant") || roles.has("customer-relationship-manager")) return false;
  if (roles.has("employee") || roles.has("operator") || roles.has("laser-designer")) return true;
  return Boolean(employeeId) && permissions.has("job.execute") && !permissions.has("job.assign");
}

export function shopNavForSession(permissions: Set<string>, roles: Set<string>) {
  const shopItems = deskNav
    .filter(
      (item) =>
        item.group === "Shop floor" &&
        permissions.has(item.permission) &&
        (item.href !== "/shop/qc" || !permissions.has("job.execute")),
    )
    .map(deskNavItem);
  if (roles.has("admin")) return shopItems;
  const shopDefaultPerms = new Set(["dashboard.view", "job.execute", "material.request", "inventory.view", "qc.decide"]);
  const extraDesk = deskSidebarEntries()
    .filter((item) => permissions.has(item.permission) && !shopDefaultPerms.has(item.permission))
    .map(deskNavItem)
    .filter((item) => !shopItems.some((row) => row.href === item.href));
  return [...shopItems, ...extraDesk];
}

/** Desk login roles shown when creating a staff (employee) user account. */
export const STAFF_LOGIN_ROLE_CODES = [
  "manager",
  "employee",
  "supervisor",
  "operator",
  "sales",
  "purchase",
  "qc",
] as const;

export function roleCodesForSelect(includeLegacy = true) {
  const primary = APP_USER_ROLE_CODES.map((code) => ({ code, label: ROLE_LABELS[code] ?? code }));
  if (!includeLegacy) return primary;
  const legacy = (["sales", "purchase", "supervisor", "operator", "qc"] as const).map((code) => ({
    code,
    label: ROLE_LABELS[code] ?? code,
  }));
  return [...primary, ...legacy];
}

function hrefAllowed(href: string, allowedRoots: readonly string[]) {
  return allowedRoots.some((root) => href === root || href.startsWith(`${root}/`));
}

type DeskNavEntry = (typeof deskNav)[number];

function deskNavItem(entry: DeskNavEntry) {
  return { href: entry.href, label: entry.label, group: entry.group };
}

/** Desk sidebar entries (excludes shop-floor routes). */
function deskSidebarEntries() {
  return deskNav.filter((item) => item.group !== "Shop floor");
}

export function deskNavForSession(permissions: Set<string>, roles: Set<string>, employeeId?: string | null) {
  const deskOnly = deskSidebarEntries();

  if (roles.has("admin")) {
    return deskOnly.map(deskNavItem);
  }

  if (isShopEmployee(roles, permissions, employeeId)) {
    return deskOnly
      .filter(
        (item) =>
          permissions.has(item.permission) && item.href !== "/dashboard" && item.href !== "/notifications",
      )
      .map(deskNavItem);
  }

  const allowedRoots = new Set<string>();
  let hasPreset = false;
  for (const role of roles) {
    const preset = ROLE_NAV_HREFS[role];
    if (preset === "*") {
      return deskOnly.map(deskNavItem);
    }
    if (preset?.length) {
      hasPreset = true;
      for (const href of preset) allowedRoots.add(href);
    }
  }

  if (hasPreset) {
    return deskOnly
      .filter((item) => (item.href === "/leads" || hrefAllowed(item.href, [...allowedRoots])) && permissions.has(item.permission))
      .map(deskNavItem);
  }

  return deskNav.filter((item) => permissions.has(item.permission)).map(deskNavItem);
}
