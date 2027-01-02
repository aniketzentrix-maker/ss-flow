/** Human labels for known URL segments in desk / shop routes. */
const SEGMENT_LABELS: Record<string, string> = {
  dashboard: "Dashboard",
  help: "Help Center",
  shop: "Shop",
  users: "Users",
  employees: "Employees",
  products: "Products",
  catalog: "Catalog",
  categories: "Categories",
  suppliers: "Suppliers",
  machines: "Machines",
  dies: "Dies",
  leads: "Leads",
  "work-queue": "Activity Queue",
  sales: "Sales orders",
  "purchase-orders": "Purchase orders",
  requisitions: "Requisitions",
  jobs: "Jobs",
  orders: "Orders",
  "job-approvals": "Job approvals",
  production: "Production",
  dispatch: "Dispatch",
  inventory: "Inventory",
  inward: "Stock In",
  register: "Stock Register",
  factories: "Factories",
  batches: "Batches",
  ledger: "Stock History",
  outward: "Stock Out",
  movements: "Movement",
  qc: "QC",
  reservations: "Reservations",
  transfer: "Transfers",
  transfers: "Transfer",
  adjust: "Adjust",
  alerts: "Alerts",
  reports: "Reports",
  materials: "Materials",
  "material-requests": "Material requests",
  quality: "Quality",
  maintenance: "Maintenance",
  notifications: "Notifications",
  settings: "Plant setup",
  admin: "Admin",
  roles: "Roles",
  designations: "Designations",
  receipts: "Receipts",
  bom: "BOM",
  print: "Print",
  new: "New",
  edit: "Edit",
  history: "History",
  requests: "Requests",
  start: "Start",
  submit: "Submit",
  active: "Active",
  "audit-trail": "Audit trail",
  "sales-orders": "Sales orders",
};

/** Path segments that are routing namespaces, not real list pages. */
const NAMESPACE_SEGMENTS = new Set(["catalog", "orders", "materials", "batches", "transfers", "movements"]);

/** When the computed parent has no list page, map it to a sensible module home. */
const PARENT_ALIASES: Record<string, string> = {
  "/receipts": "/inventory/inward",
  "/categories": "/products",
};

const HOME_DESK = { href: "/dashboard", label: "Home" };
const HOME_SHOP = { href: "/shop", label: "Shop" };

export type DeskCrumb = { href: string; label: string };

function isDynamicSegment(segment: string) {
  if (SEGMENT_LABELS[segment]) return false;
  if (/^\d+$/.test(segment)) return true;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(segment)) return true;
  // Prisma/cuid-style ids
  if (/^c[a-z0-9]{20,}$/i.test(segment)) return true;
  if (segment.length >= 16 && /^[a-z0-9_-]+$/i.test(segment)) return true;
  return false;
}

function labelForSegment(segment: string) {
  if (SEGMENT_LABELS[segment]) return SEGMENT_LABELS[segment];
  if (isDynamicSegment(segment)) return "Details";
  return segment
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function homeForPath(pathname: string) {
  return pathname === "/shop" || pathname.startsWith("/shop/") ? HOME_SHOP : HOME_DESK;
}

function isHomePath(pathname: string) {
  return pathname === "/dashboard" || pathname === "/shop" || pathname === "/";
}

/**
 * Build a breadcrumb trail from the current pathname.
 * Dynamic id segments render as "Details". Namespace-only segments
 * (e.g. catalog) link to their parent list when that list exists.
 */
export function buildDeskBreadcrumbs(pathname: string): DeskCrumb[] {
  const clean = pathname.split("?")[0]?.replace(/\/+$/, "") || "/";
  const home = homeForPath(clean);

  if (isHomePath(clean)) {
    return [{ href: home.href, label: home.label }];
  }

  const parts = clean.split("/").filter(Boolean);
  const crumbs: DeskCrumb[] = [{ href: home.href, label: home.label }];

  let acc = "";
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index]!;
    acc += `/${part}`;

    // Skip repeating the home root segment.
    if ((part === "dashboard" && home.href === "/dashboard") || (part === "shop" && home.href === "/shop")) {
      continue;
    }

    let href = acc;
    // Namespace folders without their own index page link to the parent module.
    if (NAMESPACE_SEGMENTS.has(part) && index === parts.length - 1) {
      const parent = acc.slice(0, acc.lastIndexOf("/")) || home.href;
      href = parent === "" ? home.href : parent;
    } else if (NAMESPACE_SEGMENTS.has(part)) {
      // Mid-path namespace: keep href to parent module for a safer click target.
      const parent = acc.slice(0, acc.lastIndexOf("/"));
      href = parent || home.href;
    }

    // Prefer products hub for catalog routes.
    if (part === "catalog") {
      href = "/products";
    }
    if (part === "orders" && acc.startsWith("/jobs/")) {
      href = "/jobs";
    }

    crumbs.push({ href, label: labelForSegment(part) });
  }

  return crumbs;
}

/** Parent path for the back button — skips namespace-only folders. */
export function resolveDeskBackHref(pathname: string): string | null {
  const clean = pathname.split("?")[0]?.replace(/\/+$/, "") || "/";
  if (isHomePath(clean)) return null;

  const home = homeForPath(clean);
  const parts = clean.split("/").filter(Boolean);

  // Drop current leaf.
  parts.pop();

  // Drop trailing namespace segments so back lands on a real page.
  while (parts.length && NAMESPACE_SEGMENTS.has(parts[parts.length - 1]!)) {
    parts.pop();
  }

  // Avoid backing onto the raw home segment path twice.
  if (!parts.length || (parts.length === 1 && (parts[0] === "dashboard" || parts[0] === "shop"))) {
    return home.href;
  }

  const href = `/${parts.join("/")}`;
  return PARENT_ALIASES[href] ?? href;
}

export function backLabelForHref(href: string, crumbs: DeskCrumb[]) {
  const match = crumbs.find((crumb) => crumb.href === href);
  if (match) return `Back to ${match.label}`;
  if (href === "/dashboard") return "Back to Home";
  if (href === "/shop") return "Back to Shop";
  return "Back";
}
