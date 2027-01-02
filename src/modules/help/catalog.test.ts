import assert from "node:assert/strict";
import test from "node:test";
import type { SessionUser } from "@/lib/auth/session";
import { deskNav } from "@/lib/permissions";
import { permissionsForSession } from "@/lib/rbac/authz";
import { helpGuidesForSession } from "./catalog";

function session(roles: string[], permissions: string[], overrides: Partial<SessionUser> = {}): SessionUser {
  const roleSet = new Set(roles);
  return {
    userId: "user",
    email: "staff@example.invalid",
    name: "Staff",
    employeeId: "employee",
    roles: roleSet,
    permissions: permissionsForSession(roleSet, permissions),
    plantIds: ["plant"],
    ...overrides,
  };
}

test("each workspace navigation module has a documented purpose and steps", () => {
  const admin = session(["admin"], []);
  const guideMap = new Map(
    [...helpGuidesForSession(admin, "desk"), ...helpGuidesForSession(admin, "shop")]
      .map(guide => [guide.href, guide]),
  );
  for (const entry of deskNav) {
    if (entry.href === "/shop/qc") continue; // Shop navigation puts QC in its own workspace when job execution is unavailable.
    const guide = guideMap.get(entry.href);
    assert.ok(guide, entry.href);
    assert.ok(guide.features.some(feature => feature.steps.length > 0), entry.href);
  }
  const qc = helpGuidesForSession(session(["qc"], ["qc.decide", "dashboard.view"]), "shop");
  assert.ok(qc.some(guide => guide.href === "/shop/qc"));
});

test("lead readers cannot see management guides and transfer-only users cannot see lead reports", () => {
  const reader = session(["customer-relationship-manager"], ["lead.view"]);
  const visible = helpGuidesForSession(reader, "desk");
  assert.deepEqual(visible.map(guide => guide.href).sort(), ["/inventory/quotes", "/leads"]);
  const titles = visible.find(guide => guide.href === "/leads")!.features.map(feature => feature.title);
  assert.ok(titles.includes("My Follow-ups"));
  assert.ok(!titles.includes("Create or resume a lead"));
  assert.ok(!titles.includes("Transfer lead access"));
  assert.ok(!titles.includes("Team Queue"));

  const recipient = session(["employee"], ["lead.view", "dashboard.view"], { transfersOnly: true });
  const lead = helpGuidesForSession(recipient, "desk").find(guide => guide.href === "/leads");
  assert.ok(lead);
  assert.ok(!lead.features.some(feature => feature.href === "/leads/reports"));
});

test("module and feature permissions are checked independently", () => {
  const person = session(["sales"], ["lead.view", "lead.manage", "inventory.view"]);
  const guides = helpGuidesForSession(person, "desk");
  assert.ok(guides.some(guide => guide.href === "/inventory"));
  assert.ok(!guides.some(guide => guide.href === "/inventory/adjust"));
  assert.ok(!guides.some(guide => guide.href === "/roles"));
  const leads = guides.find(guide => guide.href === "/leads");
  assert.ok(leads?.features.some(feature => feature.href === "/leads/new"));
  assert.ok(!leads?.features.some(feature => feature.title === "Send or update a meeting invite"));
});

test("shop-only and external users stay in their available workspaces", () => {
  const operator = session(["employee"], ["job.execute", "material.request", "lead.view"]);
  const shop = helpGuidesForSession(operator, "shop");
  assert.ok(shop.some(guide => guide.href === "/shop/jobs"));
  assert.ok(shop.some(guide => guide.href === "/shop/requests"));
  assert.ok(shop.every(guide => guide.href.startsWith("/shop/")));

  const customer = helpGuidesForSession(session(["customer"], ["dashboard.view", "sales.view"]), "desk");
  assert.deepEqual(customer.map(guide => guide.href), ["/dashboard", "/sales", "/notifications"]);
});
