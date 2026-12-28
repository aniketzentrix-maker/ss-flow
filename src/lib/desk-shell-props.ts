import { cache } from "react";
import { hasPermission } from "@/lib/rbac/authz";
import { prisma } from "@/db";
import type { SessionUser } from "@/lib/auth/session";
import { deskGreetingLabel } from "@/lib/desk-greeting";
import { deskNavForSession, isShopEmployee, shopNavForSession } from "@/lib/permissions";
import { formatDeskNavDate, when } from "@/lib/format";
import { listNotifications, listShifts, unreadCount } from "@/lib/queries";

export function isShopFloorOperator(session: SessionUser) {
  return isShopEmployee(session.roles, session.permissions, session.employeeId);
}

/** Request-scoped plant name lookup (layout may share across nested RSC work). */
const plantNameForId = cache(async (plantId: string) => {
  const plant = await prisma.plant.findUnique({
    where: { id: plantId },
    select: { name: true },
  });
  return plant?.name ?? null;
});

export async function loadDeskShellProps(session: SessionUser, mode: "desk" | "shop") {
  const started = performance.now();
  // Bell only shows 8 notes — fetch 8, not 30.
  const [unread, notes, plantName, shifts] = await Promise.all([
    unreadCount(session).catch(() => 0),
    listNotifications(session, 8).catch(() => []),
    session.plantIds[0]
      ? plantNameForId(session.plantIds[0]).catch(() => null)
      : Promise.resolve(null),
    listShifts(session.plantIds).catch(() => []),
  ]);
  if (process.env.NODE_ENV === "development") {
    console.info(`[perf] loadDeskShellProps: ${Math.round(performance.now() - started)}ms`);
  }
  const shiftLabel =
    shifts.map((shift) => `${shift.name} ${shift.startTime}–${shift.endTime}`).join(" · ") ||
    "No shift configured";
  const canOpenShop = isShopFloorOperator(session) || ["job.execute", "qc.decide", "material.request"]
    .some(permission => session.permissions.has(permission));
  const items =
    mode === "shop"
      ? shopNavForSession(session.permissions, session.roles)
      : deskNavForSession(session.permissions, session.roles, session.employeeId).filter(item => {
          if (item.group !== "Shop floor") return true;
          if (!canOpenShop) return false;
          return Boolean(session.employeeId) || !["/shop/jobs", "/shop/history"].includes(item.href);
        });

  if (mode === "desk") {
    const visible = (href: string) => items.some(item => item.href === href);
    if (visible("/leads")) {
      items.push({ href: "/leads/reports", label: "Lead reports", group: "CRM" });
      if (hasPermission(session, "lead.manage") && !session.transfersOnly) {
        items.push({ href: "/leads/new", label: "New lead", group: "CRM" });
      }
    }
    if (visible("/purchase-orders") && hasPermission(session, "purchase.manage")) {
      items.push({ href: "/suppliers", label: "Suppliers", group: "Purchase" });
    }
    if (hasPermission(session, "role.manage")) {
      items.push({ href: "/roles", label: "Roles", group: "Administration" });
    }
    if (hasPermission(session, "plant.manage")) {
      items.push({ href: "/settings", label: "Settings", group: "Administration" });
    }
  }

  return {
    mode,
    greetingLabel: deskGreetingLabel(session.roles, session.name),
    dateLabel: formatDeskNavDate(new Date()),
    userName: session.name,
    email: session.email,
    plantName: plantName ?? "Plant",
    shiftLabel,
    unread,
    notes: notes.map((row) => ({
      id: row.id,
      title: row.title,
      body: row.body,
      href: row.href,
      unread: !row.readAt,
      when: when(row.createdAt),
    })),
    items,
  };
}
