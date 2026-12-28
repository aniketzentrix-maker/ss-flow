import type { DeskNavItem } from "./desk-nav-ui";

// The server resolves role, permission and transfer visibility before supplying items.
const modules = [
  { id: "crm", label: "CRM", routes: ["/leads", "/leads/reports"] },
  { id: "sales", label: "Sales", routes: ["/sales"] },
  { id: "purchase", label: "Purchase", routes: ["/purchase-orders", "/suppliers", "/requisitions", "/receipts"] },
  { id: "inventory", label: "Inventory", routes: ["/inventory/register", "/inventory", "/products", "/material-requests", "/categories"] },
  { id: "production", label: "Production", routes: ["/production", "/jobs", "/job-approvals", "/machines", "/dies"] },
  { id: "dispatch", label: "Dispatch", routes: ["/dispatch"] },
  { id: "quality", label: "Quality", routes: ["/quality"] },
  { id: "maintenance", label: "Maintenance", routes: ["/maintenance"] },
  { id: "employees", label: "Employees", routes: ["/employees", "/designations"] },
  { id: "reports", label: "Reports", routes: ["/reports"] },
  { id: "settings", label: "Administration", routes: ["/users", "/roles", "/settings", "/admin"] },
  { id: "dashboard", label: "Dashboard", routes: ["/dashboard"] },
  { id: "notifications", label: "Notifications", routes: ["/notifications"] },
  { id: "shop", label: "Shop floor", routes: ["/shop"] },
];

export function moduleForPath(path: string) {
  return modules.find(module => module.routes.some(route => path === route || path.startsWith(route + "/")));
}

export function visibleApplications(items: DeskNavItem[]) {
  return modules.flatMap(module => {
    const links = items.filter(item => moduleForPath(item.href) === module);
    const entry = module.routes.map(route => links.find(item => item.href === route)).find(Boolean) ?? links[0];
    return entry ? [{ ...module, href: entry.href, links }] : [];
  });
}
