import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { ListView, KanbanView, FormView, StatusBar, ViewSwitcher, type Transition } from "./index";

const dom = new JSDOM("<main></main>", { url: "http://localhost/" });
const { window } = dom;
Object.assign(globalThis, {
  window, document: window.document, self: window, location: window.location,
  HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true
});
let root: Root;
const host = document.querySelector("main")!;
function render(node: ReactNode) {
  root = createRoot(host);
  act(() => root.render(<AppRouterContext.Provider value={{} as React.ContextType<typeof AppRouterContext>}>
    {node}
  </AppRouterContext.Provider>));
}
afterEach(() => act(() => root.unmount()));
function find(selector: string) {
  const el = host.querySelector<HTMLElement>(selector);
  assert.ok(el, selector);
  return el;
}
function click(selector: string) {
  act(() => find(selector).click());
}
const rows = [{ id: "A", name: "First" }, { id: "B", name: "Second" }];
type Row = typeof rows[number];
const getRowKey = (row: Row) => row.id;
const options = [{ id: "a", label: "Open" }, { id: "b", label: "Closed" }];
const list = {
  title: "Items", rows, getRowKey, path: "/items",
  query: { page: "2", status: "a", sort: "name", dir: "asc" },
  columns: [
    { id: "name", label: "Name", sortKey: "name", cell: (r: Row) => <strong>{r.name}</strong> },
    { id: "id", label: "Code", group: getRowKey, cell: getRowKey }
  ],
  pagination: { page: 2, total: 8, pageSize: 2, sizes: [2, 4] }
};
test("list renders cells and toggles column visibility", () => {
  render(<ListView {...list} />);
  assert.equal(find("tbody strong").textContent, "First");
  click("details input");
  assert.equal(host.querySelector("tbody strong"), null);
});
test("sorting toggles direction and resets page while preserving status", () => {
  render(<ListView {...list} />);
  assert.equal(find("thead a").getAttribute("href"), "/items?status=a&sort=name&dir=desc");
});
test("filters submit multiple fields and date, clear preserves sort", () => {
  render(<ListView {...list} fields={[{ id: "status", label: "Status", type: "select", options },
    { id: "from", label: "From", type: "date" }]} />);
  (find("[name=q]") as HTMLInputElement).value = "test";
  (find("[name=from]") as HTMLInputElement).value = "2026-01-01";
  assert.deepEqual(Object.fromEntries(new window.FormData(find("form") as HTMLFormElement)),
    { q: "test", status: "a", from: "2026-01-01", sort: "name", dir: "asc" });
  assert.equal(find("form a").getAttribute("href"), "/items?sort=name&dir=asc");
});
test("page links preserve filters and page size resets page", () => {
  render(<ListView {...list} />);
  assert.match(find('[aria-label="Next"]').getAttribute("href")!, /status=a.*page=3/);
  assert.match(find('[aria-label="4 rows per page"]').getAttribute("href")!, /pageSize=4$/);
});
test("bulk actions receive only the selected records", async () => {
  let result: Row[] = [];
  render(<ListView {...list} bulkActions={items => [{ id: "run", label: "Run", run: () => { result = items; } }]} />);
  click('tbody [aria-label="Select B"]');
  await act(async () => find("details button").click());
  assert.deepEqual(result, [rows[1]]);
});
test("grouping uses the supplied page", () => {
  render(<ListView {...list} />);
  const select = find("select") as HTMLSelectElement;
  select.value = "id";
  act(() => { select.dispatchEvent(new window.Event("change", { bubbles: true })); });
  assert.equal(host.querySelectorAll("table").length, 2);
});

const board = {
  title: "Board", columns: options, rows, getRowKey,
  stage: () => "a", card: (row: Row) => ({ title: row.name, subtitle: row.id })
};
test("board is read only without a transition adapter", () => {
  render(<KanbanView {...board} />);
  assert.equal(find("article h3").textContent, "First");
  assert.equal(find("article").draggable, false);
  assert.equal(host.querySelector("select"), null);
});
async function drop() {
  await act(async () => {
    const start = new window.Event("dragstart", { bubbles: true });
    Object.assign(start, { dataTransfer: { setData() {} } });
    find("article").dispatchEvent(start);
    find('[aria-label="Closed"]').dispatchEvent(new window.Event("drop", { bubbles: true }));
  });
}
for (const scenario of ["denied", "invalid", "rejected", "offline", "confirmed"]) {
  test("drop stays in server-provided lane until refresh · " + scenario, async () => {
    let calls = 0;
    const transition: Transition<Row> = {
      canMove: () => scenario !== "denied",
      validate: () => scenario === "invalid" ? { ok: false, message: "Invalid" } : { ok: true },
      mutate: async () => {
        calls++;
        if (scenario === "offline") throw Error();
        return scenario === "confirmed" ? { ok: true } : { ok: false, message: "Rejected" };
      }
    };
    render(<KanbanView {...board} transition={transition} />);
    await drop();
    assert.equal(calls, ["denied", "invalid"].includes(scenario) ? 0 : 1);
    assert.equal(host.querySelector('[aria-label="Closed"] article'), null);
    assert.equal(!!host.querySelector("[role=alert]"), scenario !== "confirmed");
  });
}
test("form keeps tab values, limits editing and renders activity", () => {
  render(<FormView title="Item" readOnly primary={<button>Save</button>} activity="History"
    tabs={options.map(o => ({ ...o, content: <input defaultValue={o.label} /> }))}>
    <input />
  </FormView>);
  assert.equal(find("aside").textContent, "History");
  assert.ok(find("input").matches(":disabled"));
  assert.doesNotMatch(host.textContent!, /Save/);
  click('[role=tab]:last-child');
  assert.equal((find('[role=tabpanel]:not([hidden]) input') as HTMLInputElement).value, "Closed");
  assert.equal(host.querySelectorAll("input").length, 3);
});
test("status bar marks current stage", () => {
  render(<StatusBar stages={options} current="b" />);
  assert.equal(find('[aria-current=step]').textContent, "Closed");
});
test("switcher reports requested view", () => {
  let value = "";
  render(<ViewSwitcher views={options} current="a" onChange={id => { value = id; }} />);
  click('[aria-pressed=false]');
  assert.equal(value, "b");
});
