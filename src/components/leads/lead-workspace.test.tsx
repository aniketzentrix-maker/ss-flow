import assert from "node:assert/strict";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { LeadWorkspace, type LeadCard } from "./lead-workspace";
import { LeadListFilters } from "./lead-list-filters";
import { leadPageOptions, pipelineTargets } from "./pipeline";

const sample: LeadCard = {
  id: "abc", number: "LD-001", customer: "Test buyer", company: "Sheet Works", phone: "9876543210",
  status: "NEW", source: "PHONE", products: 3, creator: "Creator", assigned: "Assignee",
  recipients: "Recipient", created: "Today", required: "—", promised: "—", followUp: "Tomorrow",
  overdue: false, stale: "none", manage: true, targets: ["CONTACTED", "LOST"],
};

test("list inputs whitelist order and sizes, with inclusive IST dates", () => {
  const options = leadPageOptions({ assigned: "e", from: "2026-12-27", to: "2026-12-27", sort: "phone", pageSize: "2000" });
  assert.equal(options.sort, undefined);
  assert.equal(options.pageSize, 20);
  assert.equal(options.assignedEmployeeId, "e");
  assert.equal(options.createdRange?.gte?.toISOString(), "2026-12-26T18:30:00.000Z");
  assert.equal(options.createdRange?.lt?.toISOString(), "2026-12-27T18:30:00.000Z");
});
test("stage choices require manage access and respect the existing transition table", () => {
  const row = { status: "NEW", salesOrderId: null, orderType: "CUSTOM" };
  assert.deepEqual(pipelineTargets(row, true), sample.targets);
  assert.deepEqual(pipelineTargets(row, false), []);
  assert.deepEqual(pipelineTargets({ ...row, salesOrderId: "closed" }, true), []);
  for (const status of ["CONVERTED", "DRAFT", "DISCARDED"]) {
    assert.deepEqual(pipelineTargets({ ...row, status }, true), []);
  }
  assert.deepEqual(pipelineTargets({ ...row, status: "VERIFIED" }, true), ["LOST"]);
});

function mount(view: string, row = sample) {
  const { window } = new JSDOM("<main></main>", { url: "http://localhost/leads?q=buyer" });
  Object.assign(globalThis, { window, document: window.document, self: window, location: window.location,
    HTMLElement: window.HTMLElement, HTMLInputElement: window.HTMLInputElement, HTMLSelectElement: window.HTMLSelectElement,
    FormData: window.FormData, IS_REACT_ACT_ENVIRONMENT: true });
  const root = createRoot(document.querySelector("main")!);
  const query = { q: "buyer", view, assigned: "e", page: "2" };
  let navigation = "";
  const router = { replace: (href: string) => { navigation = href; }, refresh: () => { navigation = "refresh"; } };
  act(() => root.render(<AppRouterContext.Provider value={router as unknown as React.ContextType<typeof AppRouterContext>}>
    <SearchParamsContext.Provider value={new URLSearchParams(query)}>
      <LeadWorkspace query={query} toolbar={null} rows={[row]} pagination={{ page: 2, pageSize: 20, total: 45 }}
        beforeRows={<LeadListFilters products={[]} employees={[{ id: "e", name: "Employee" }]} selectedStatus="" availableStatuses={["NEW"]} />} />
    </SearchParamsContext.Provider>
  </AppRouterContext.Provider>));
  return { window, navigation: () => navigation, close() { act(() => root.unmount()); window.close(); } };
}
test("CRM list links, pagination, search and status filter preserve the selected employee", () => {
  const app = mount("list");
  try {
    assert.ok(document.querySelector('tbody a[href="/leads/abc"]'));
    assert.match(document.querySelector("tbody")!.textContent!, /Recipient/);
    assert.match(document.querySelector('[aria-label=Next]')!.getAttribute("href")!, /assigned=e.*page=3/);
    const status = document.querySelector<HTMLSelectElement>('[name=status]')!;
    status.value = "OVERDUE";
    act(() => { status.dispatchEvent(new app.window.Event("change", { bubbles: true })); });
    const values = new URL(app.navigation(), "http://localhost").searchParams;
    assert.equal(values.get("q"), "buyer");
    assert.equal(values.get("assigned"), "e");
    assert.equal(values.get("status"), "OVERDUE");
    assert.equal(values.has("page"), false);
  } finally { app.close(); }
});
test("approval-only cards expose no delete or move action", () => {
  const app = mount("kanban", { ...sample, manage: false, targets: [] });
  try {
    assert.equal(document.querySelector("article")!.draggable, false);
    assert.equal(document.querySelector('article select, article [aria-label="Delete lead"]'), null);
    assert.match(document.querySelector("article")!.textContent!, /Assignee/);
  } finally { app.close(); }
});
for (const success of [false, true]) {
  test("CRM drop requires a follow-up and refreshes only on confirmation · " + success, async t => {
    const app = mount("kanban");
    try {
      const { window } = app;
      const dialog = document.querySelector("dialog")!;
      dialog.showModal = () => { dialog.open = true; };
      dialog.close = () => { dialog.open = false; };
      let posted = "";
      t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
        posted = url;
        assert.equal(JSON.parse(String(init.body)).status, "CONTACTED");
        return Response.json(success ? { data: { id: "abc", status: "CONTACTED" } } :
          { error: { message: "Access revoked" } }, { status: success ? 200 : 403 });
      });
      await act(async () => {
        const event = new window.Event("dragstart", { bubbles: true });
        Object.assign(event, { dataTransfer: { setData() {} } });
        document.querySelector("article")!.dispatchEvent(event);
        document.querySelector('[aria-label="Contacted"]')!.dispatchEvent(new window.Event("drop", { bubbles: true }));
      });
      assert.equal(dialog.open, true);
      assert.equal(posted, "");
      assert.equal(dialog.querySelector("form")!.checkValidity(), false);
      dialog.querySelector("input")!.value = "2027-01-01T10:00";
      await act(async () => { dialog.querySelector("form")!.requestSubmit(); });
      assert.equal(posted, "/api/v1/leads/abc/status");
      assert.equal(app.navigation(), success ? "refresh" : "");
      assert.ok(document.querySelector('[aria-label="New enquiry"] article'));
      if (!success) assert.match(document.querySelector('[role=alert]')!.textContent!, /Access revoked/);
    } finally { app.close(); }
  });
}
