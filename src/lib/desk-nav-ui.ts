import type { LucideIcon } from "lucide-react";
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowDownToLine,
  ArrowUpFromLine,
  Bell,
  BookOpen,
  CalendarSync,
  BriefcaseBusiness,
  ChartNoAxesCombined,
  ClipboardCheck,
  ClipboardList,
  ClipboardPlus,
  Cog,
  ContactRound,
  Factory,
  FileBarChart,
  FileText,
  FilePenLine,
  HandCoins,
  Folder,
  History,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  Package,
  PackageMinus,
  PackagePlus,
  PackageSearch,
  ScrollText,
  ReceiptText,
  Route,
  Store,
  ShieldCheck,
  ShoppingCart,
  SlidersHorizontal,
  Truck,
  ListTodo,
  CalendarDays,
  Phone,
  Tag,
  UserRoundPlus,
  UsersRound,
  Warehouse,
  Wrench,
} from "lucide-react";

export type DeskNavItem = { href: string; label: string; group: string };

export type SidebarBlock =
  | { type: "link"; href: string }
  | { type: "group"; id: string; label: string; hrefs: string[] };

export const NAV_ICONS: Record<string, LucideIcon> = {
  "/dashboard": LayoutDashboard,
  "/users": UsersRound,
  "/employees": ContactRound,
  "/categories": Folder,
  "/inventory/outward": ArrowUpFromLine,
  "/inventory/inward": ArrowDownToLine,
  "/products": LayoutGrid,
  "/suppliers": Store,
  "/machines": Cog,
  "/dies": LayoutGrid,
  "/leads": UserRoundPlus,
  "/sales": HandCoins,
  "/purchase-orders": ShoppingCart,
  "/inventory/price-books": Tag,
  "/inventory/quotes": FilePenLine,
  "/inventory/invoices": ReceiptText,
  "/inventory/recurring-invoices": CalendarSync,
  "/requisitions": ClipboardList,
  "/jobs": BriefcaseBusiness,
  "/job-approvals": ClipboardCheck,
  "/production": ChartNoAxesCombined,
  "/production/routing": Route,
  "/dispatch": Truck,
  "/inventory": Package,
  "/stock-in": PackagePlus,
  "/stock-issue": PackageMinus,
  "/inventory/register": BookOpen,
  "/inventory/factories": Factory,
  "/inventory/batches": Layers,
  "/inventory/ledger": ArrowLeftRight,
  "/inventory/qc": ShieldCheck,
  "/inventory/reservations": ClipboardPlus,
  "/inventory/transfer": ArrowLeftRight,
  "/inventory/adjust": SlidersHorizontal,
  "/inventory/alerts": AlertTriangle,
  "/inventory/reports": FileBarChart,
  "/material-requests": PackageSearch,
  "/quality": ShieldCheck,
  "/maintenance": Wrench,
  "/reports": FileBarChart,
  "/reports/purchase-orders": ShoppingCart,
  "/reports/sales-orders": FileText,
  "/reports/inventory": Package,
  "/reports/audit-trail": ScrollText,
  "/notifications": Bell,
  "/tasks": ListTodo,
  "/meetings": CalendarDays,
  "/calls": Phone,
  "/settings": SlidersHorizontal,
  "/roles": ShieldCheck,
  "/shop": LayoutDashboard,
  "/shop/jobs": BriefcaseBusiness,
  "/shop/requests": PackageSearch,
  "/shop/history": History,
  "/shop/alerts": Bell,
  "/shop/qc": ShieldCheck,
};

/** Operator shop-floor sidebar (same chrome as desk). */
export const SHOP_SIDEBAR_BLOCKS: SidebarBlock[] = [
  { type: "link", href: "/shop" },
  { type: "link", href: "/shop/jobs" },
  { type: "link", href: "/shop/requests" },
  { type: "link", href: "/shop/history" },
  { type: "link", href: "/shop/alerts" },
];

export function sidebarBlocksFromItems(items: DeskNavItem[]): SidebarBlock[] {
  const preferred = [
    "/shop",
    "/shop/jobs",
    "/shop/requests",
    "/shop/history",
    "/shop/alerts",
    "/shop/qc",
  ];
  const seen = new Set<string>();
  const blocks: SidebarBlock[] = [];
  for (const href of preferred) {
    if (items.some((item) => item.href === href)) {
      blocks.push({ type: "link", href });
      seen.add(href);
    }
  }
  for (const item of items) {
    if (seen.has(item.href)) continue;
    blocks.push({ type: "link", href: item.href });
  }
  return blocks;
}

export const SHOP_QC_SIDEBAR_BLOCKS: SidebarBlock[] = [
  { type: "link", href: "/shop/qc" },
  { type: "link", href: "/shop/alerts" },
];

export const SIDEBAR_GROUP_ICONS: Record<string, LucideIcon> = {
  jobs: BriefcaseBusiness,
  production: ChartNoAxesCombined,
  inventory: Warehouse,
  quality: ShieldCheck,
  reports: FileBarChart,
  activities: ListTodo,
  settings: SlidersHorizontal,
};

/** Flat sidebar order (no section headings). */
export const SIDEBAR_BLOCKS: SidebarBlock[] = [
  { type: "link", href: "/dashboard" },
  { type: "link", href: "/users" },
  { type: "link", href: "/employees" },
  { type: "link", href: "/leads" },
  { type: "group", id: "activities", label: "Activities", hrefs: ["/tasks", "/meetings", "/calls"] },
  { type: "link", href: "/requisitions" },
  { type: "group", id: "jobs", label: "Jobs", hrefs: ["/jobs", "/job-approvals"] },
  {
    type: "group",
    id: "production",
    label: "Production",
    hrefs: ["/production", "/production/routing", "/dispatch"],
  },
  {
    type: "group",
    id: "inventory",
    label: "Inventory",
    hrefs: ["/inventory/inward", "/inventory/register", "/inventory/outward", "/inventory/ledger"],
  },
  { type: "link", href: "/products" },
  { type: "link", href: "/inventory" },
  { type: "link", href: "/inventory/price-books" },
  { type: "link", href: "/inventory/quotes" },
  { type: "link", href: "/inventory/invoices" },
  { type: "link", href: "/inventory/recurring-invoices" },
  { type: "link", href: "/sales" },
  { type: "link", href: "/purchase-orders" },
  { type: "link", href: "/suppliers" },
  { type: "link", href: "/stock-in" },
  { type: "link", href: "/stock-issue" },
  { type: "group", id: "quality", label: "Quality", hrefs: ["/quality", "/maintenance"] },
  { type: "group", id: "reports", label: "Reports", hrefs: ["/reports", "/reports/purchase-orders", "/reports/sales-orders", "/reports/inventory", "/reports/audit-trail"] },
  { type: "link", href: "/notifications" },
  { type: "group", id: "settings", label: "Settings", hrefs: ["/settings", "/roles"] },
];

export function itemByHref(items: DeskNavItem[], href: string) {
  return items.find((item) => item.href === href);
}
