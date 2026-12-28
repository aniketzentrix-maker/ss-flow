import { test } from "node:test";
import assert from "node:assert/strict";
import { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { JSDOM } from "jsdom";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { DeskShell } from "./desk-shell";
import { ApplicationItems, ErpLauncher } from "./erp-launcher";

const router = {} as React.ContextType<typeof AppRouterContext>;
const items = [
  { href: "/leads", label: "Leads", group: "CRM" },
  { href: "/leads/reports", label: "Lead reports", group: "CRM" },
  { href: "/leads/new", label: "New lead", group: "CRM" },
  { href: "/inventory/outward", label: "Stock Out", group: "Inventory" },
];
function shell(path: string, links = items) {
  const markup = renderToStaticMarkup(<AppRouterContext.Provider value={router}>
    <PathnameContext.Provider value={path}>
      <DeskShell mode={path.startsWith("/shop") ? "shop" : "desk"} items={links}
        email="test@example.org" userName="Test User" dateLabel="" greetingLabel="Test"
        plantName="Plant" shiftLabel="" unread={1} notes={[]}>
        {path === "/applications" ? <ErpLauncher current="crm" /> : "Record"}
      </DeskShell>
    </PathnameContext.Provider>
  </AppRouterContext.Provider>);
  return new JSDOM(markup).window.document;
}

test("launcher uses only allowed entry points, including partial inventory access", () => {
  const doc = shell("/applications");
  assert.deepEqual([...doc.querySelectorAll('nav[aria-label="Applications"] a')].map(a => a.getAttribute("href")),
    ["/leads", "/inventory/outward"]);
  assert.equal(doc.querySelector('[aria-current=true]')?.getAttribute("href"), "/leads");
  assert.equal(doc.querySelector("dialog,aside"), null);
});
test("lead detail has CRM navigation, profile and no disallowed new lead shortcut", () => {
  const doc = shell("/leads/123", items.slice(0, 1));
  assert.equal(doc.querySelector('header [aria-current=page]')?.getAttribute("href"), "/leads");
  assert.equal(doc.querySelector('a[aria-label="Open applications"]')?.getAttribute("href"), "/applications?from=crm");
  assert.equal(doc.querySelector('a[href="/leads/new"]'), null);
  assert.ok(doc.querySelector('[aria-label="User profile"]'));
  assert.ok(doc.querySelector('[aria-label="Sign out"]'));
});
test("most specific route is active, including overflow menu pages", () => {
  const doc = shell("/leads/new");
  const links = doc.querySelectorAll("header a[aria-current=page]");
  assert.ok(links.length);
  for (const link of links) assert.equal(link.getAttribute("href"), "/leads/new");
});
test("shop keeps operator navigation", () => {
  const doc = shell("/shop", [{ href: "/shop", label: "Dashboard", group: "Shop floor" }]);
  assert.ok(doc.querySelector('[aria-label="Open navigation menu"]'));
  assert.ok(doc.querySelector('a[href="/shop"]'));
  assert.equal(doc.querySelector('[aria-label="Open applications"]'), null);
});
test("launcher search narrows apps and exposes authorized subpages", async () => {
  const { window } = new JSDOM("<main></main>", { url: "http://localhost/" });
  Object.assign(globalThis, { window, document: window.document, self: window,
    location: window.location, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(document.querySelector("main")!);
  try {
    act(() => root.render(<AppRouterContext.Provider value={router}>
      <ApplicationItems.Provider value={items}><ErpLauncher /></ApplicationItems.Provider>
    </AppRouterContext.Provider>));
    const input = document.querySelector("input")!;
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!.call(input, "report");
    act(() => { input.dispatchEvent(new window.Event("input", { bubbles: true })); });
    assert.ok(document.querySelector('a[href="/leads/reports"]'));
    assert.equal(document.querySelector('a[href="/inventory/outward"]'), null);
  } finally {
    act(() => root.unmount());
    window.close();
  }
});
