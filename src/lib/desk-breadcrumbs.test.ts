import assert from "node:assert/strict";
import test from "node:test";
import { buildDeskBreadcrumbs, resolveDeskBackHref } from "@/lib/desk-breadcrumbs";

test("dashboard breadcrumb is home only", () => {
  assert.deepEqual(buildDeskBreadcrumbs("/dashboard"), [{ href: "/dashboard", label: "Home" }]);
});

test("leads detail trail includes home, list, and details", () => {
  assert.deepEqual(buildDeskBreadcrumbs("/leads/clxyz012345678901234567"), [
    { href: "/dashboard", label: "Home" },
    { href: "/leads", label: "Leads" },
    { href: "/leads/clxyz012345678901234567", label: "Details" },
  ]);
});

test("catalog edit trail maps catalog href to products", () => {
  const crumbs = buildDeskBreadcrumbs("/products/catalog/clxyz012345678901234567/edit");
  assert.deepEqual(
    crumbs.map((c) => c.label),
    ["Home", "Products", "Catalog", "Details", "Edit"],
  );
  assert.equal(crumbs[2]?.href, "/products");
});

test("home paths have no back href", () => {
  assert.equal(resolveDeskBackHref("/dashboard"), null);
  assert.equal(resolveDeskBackHref("/shop"), null);
});

test("list pages back to home", () => {
  assert.equal(resolveDeskBackHref("/leads"), "/dashboard");
});

test("detail pages back to list", () => {
  assert.equal(resolveDeskBackHref("/leads/clxyz012345678901234567"), "/leads");
});

test("namespace folders are skipped for back", () => {
  assert.equal(resolveDeskBackHref("/products/catalog/clxyz012345678901234567"), "/products");
  assert.equal(resolveDeskBackHref("/jobs/orders/clxyz012345678901234567"), "/jobs");
});

test("orphan parents use module aliases", () => {
  assert.equal(resolveDeskBackHref("/receipts/clxyz012345678901234567"), "/inventory/inward");
  assert.equal(resolveDeskBackHref("/categories/clxyz012345678901234567"), "/products");
});
