import { RolePermissionMatrix } from "../rbac/role-permission-matrix";
import { EmployeeDirectory } from "../masters/employee-directory";
import { test } from "node:test";
import assert from "node:assert/strict";
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PathnameContext, SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { RecordList, RecordRows, RecordPage } from "./module-pages";
import { listSize } from "@/lib/listing";

function mount(content: ReactNode) {
  const { window } = new JSDOM("<main></main>", { url: "http://localhost/sales" });
  Object.assign(globalThis, { window, document: window.document, self: window, location: window.location,
    HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.querySelector("main")!;
  const root = createRoot(host);
  let opened = "";
  const router = { push: (href: string) => { opened = href; } };
  act(() => root.render(<AppRouterContext.Provider value={router as unknown as React.ContextType<typeof AppRouterContext>}>
    <PathnameContext.Provider value="/sales">
      <SearchParamsContext.Provider value={new URLSearchParams("page=3&pageSize=50&status=draft")}>
        {content}
      </SearchParamsContext.Provider>
    </PathnameContext.Provider>
  </AppRouterContext.Provider>));
  return {
    host, opened: () => opened,
    click(selector: string) {
      const element = host.querySelector<HTMLElement>(selector);
      assert.ok(element, selector);
      act(() => element.click());
    },
    close() { act(() => root.unmount()); window.close(); },
  };
}

test("order lists keep row navigation, action isolation, filter context and read-only Kanban", () => {
  let clicks = 0;
  const app = mount(<RecordList boardBy="state"
    rows={[{ id: "123", number: "SO-123", status: "Draft", privateNote: "server only" }]}
    getRowKey={r => r.id} getRowHref={r => "/sales/" + r.id}
    columns={[
      { id: "number", sortKey: "number", header: "Order", cell: row => row.number },
      { id: "state", header: "Status", group: row => row.status, cell: r => <span>{r.status}</span> },
      { id: "action", header: "Action", stopRowClick: true, cell: () => <button onClick={() => clicks++}>Review</button> },
    ]} />);
  try {
    const href = app.host.querySelector("thead a")!.getAttribute("href")!;
    assert.equal(href, "/sales?pageSize=50&status=draft&sort=number&dir=asc");
    assert.doesNotMatch(app.host.innerHTML, /server only/);
    app.click("tbody button");
    assert.equal(clicks, 1);
    assert.equal(app.opened(), "");
    app.click("tbody tr");
    assert.equal(app.opened(), "/sales/123");
    app.click("[aria-pressed=false]");
    assert.equal(app.host.querySelector('section[aria-label="Draft"] article')?.getAttribute("draggable"), "false");
    assert.ok(app.host.querySelector('article a[href="/sales/123"]'));
    app.click("article button");
    assert.equal(clicks, 2);
  } finally { app.close(); }
});

test("receipt matrix keeps row keys, navigation and status grouping", () => {
  const app = mount(<RecordRows columns={["Receipt", "Status"]} groups={[1]} boardIndex={1}
    rowKeys={["r1", "r2"]} rowHrefs={["/receipts/r1", "/receipts/r2"]}
    rows={[["GRN1", "Confirmed"], ["GRN2", "Draft"]]} />);
  try {
    app.click("tbody tr:last-child");
    assert.equal(app.opened(), "/receipts/r2");
    app.click("[aria-pressed=false]");
    assert.equal(app.host.querySelectorAll("article").length, 2);
  } finally { app.close(); }
});

test("order tabs retain input state and smart buttons select the corresponding record section", () => {
  const app = mount(<RecordPage title="PO-1" tabs={[
    { id: "items", label: "Order lines", content: <input defaultValue="30" /> },
    { id: "receipts", label: "Receipts", shortcut: { label: "Receipts", count: 2 }, content: "GRN" },
  ]}>Supplier</RecordPage>);
  try {
    app.host.querySelector("input")!.value = "31";
    app.click("button");
    assert.equal(app.host.querySelector('[aria-selected=true]')?.textContent, "Receipts");
    app.click("[role=tab]");
    assert.equal(app.host.querySelector("input")!.value, "31");
  } finally { app.close(); }
});

test("unsupported page sizes fall back to the module default", () => {
  assert.equal(listSize("10000"), 20);
  assert.equal(listSize("-1", 25), 25);
  assert.equal(listSize("50"), 50);
});

const permissions = [
  { code: "lead.manage", name: "Manage leads", module: "CRM" },
  { code: "custom.view", name: "Custom view", module: "Extra" },
];

test("filtered permissions preserve hidden selections and show additional modules", () => {
  let result: string[] = [];
  const app = mount(<RolePermissionMatrix permissions={permissions} value={["lead.manage", "hidden"]}
    onChange={next => { result = next; }} />);
  try {
    const selector = app.host.querySelector("select")!;
    act(() => {
      selector.value = "Extra";
      selector.dispatchEvent(new window.Event("change", { bubbles: true }));
    });
    assert.doesNotMatch(app.host.textContent!, /Manage leads|Clear all/);
    app.click("section section input");
    assert.deepEqual(result, ["lead.manage", "hidden", "custom.view"]);
  } finally { app.close(); }
});

test("protected role permissions remain read only", () => {
  const app = mount(<RolePermissionMatrix permissions={permissions} value={["lead.manage"]} disabled onChange={() => assert.fail()} />);
  try {
    assert.equal(app.host.querySelectorAll("section section input:disabled").length, 2);
    assert.equal(app.host.querySelectorAll("button").length, 0);
    app.click("section section input");
    assert.equal(app.host.querySelectorAll("section section input:checked").length, 1);
  } finally { app.close(); }
});

test("employee filters survive a switch from cards to list without admin actions", () => {
  const person = { code: "E1", name: "Neelam", email: "", role: "Sales", department: "CRM", manager: "No manager", active: true, self: false };
  const app = mount(<EmployeeDirectory admin={false} people={[{ ...person, id: "1" },
    { ...person, id: "2", code: "E2", name: "Harish", department: "Production" }]} />);
  try {
    assert.equal(app.host.querySelectorAll("article").length, 2);
    const selector = app.host.querySelector<HTMLSelectElement>('select[aria-label="Department"]')!;
    act(() => {
      selector.value = "CRM";
      selector.dispatchEvent(new window.Event("change", { bubbles: true }));
    });
    assert.equal(app.host.querySelectorAll("article").length, 1);
    app.click("[aria-pressed=false]");
    assert.ok(app.host.querySelector('tbody a[href="/employees/1"]'));
    assert.doesNotMatch(app.host.innerHTML, /Harish|Delete|\/edit/);
  } finally { app.close(); }
});
