import { StatusBadge } from "@/components/status-badge";
import { labelFor, toneFor } from "@/lib/format";
import type { ComponentProps, ReactNode } from "react";
import { EmptyState, type SimpleTable } from "../ui";
import type { DataTable, DataTableColumn } from "../desk/data-table";
import type { DeskFormPage } from "../desk/form-page";
import { FormView, PageToolbar } from "./index";
import { RecordViews } from "./record-views";

type Heading = { title: string; detail?: string; action?: ReactNode };

export function ListContext({ query }: { query: Record<string, string | undefined> }) {
  return ["sort", "dir", "pageSize"].map(key => query[key]
    ? <input type="hidden" key={key} name={key} value={query[key]} /> : null);
}

export function ModuleHeader({ title, detail, action }: Heading) {
  return <div className="space-y-1.5">
    <PageToolbar title={title}>{action}</PageToolbar>
    {detail && <p className="text-sm text-muted">{detail}</p>}
  </div>;
}

export function ModuleListPage({ children, ...heading }: Heading & { children: ReactNode }) {
  return <div className="min-w-0 space-y-3">
    <ModuleHeader {...heading} />
    {children}
  </div>;
}

export function RecordPage({ title, detail, children, action, tabs, primary }: ComponentProps<typeof DeskFormPage> & {
  action?: ReactNode;
  primary?: ReactNode;
  tabs?: ComponentProps<typeof FormView>["tabs"];
}) {
  return <FormView fullWidth title={title} detail={detail} status={action} primary={primary} tabs={tabs}>
    <div className="min-w-0 space-y-3">{children}</div>
  </FormView>;
}

type Column<T> = DataTableColumn<T> & {
  label?: string;
  group?: (row: T) => string;
  sortKey?: string;
};

type RecordsProps<T> = Omit<ComponentProps<typeof DataTable<T>>, "columns"> & {
  columns: Column<T>[];
  boardBy?: string;
  pageSearch?: boolean;
};

// Run formatting, permission gates and row callbacks on the server. Only the
// displayed cells and grouping labels cross the client boundary.
export function RecordList<T>({ rows, columns, getRowKey, getRowHref, boardBy, pageSearch,
  emptyTitle, emptyDetail, emptyAction }: RecordsProps<T>) {
  if (!rows.length) return <EmptyState title={emptyTitle ?? "Nothing to show yet"} detail={emptyDetail} action={emptyAction} />;
  const records = rows.map(row => {
    const cells = columns.map(c => c.cell(row));
    return {
      id: getRowKey(row), href: getRowHref?.(row), cells,
      labels: columns.map((c, index) => {
        const value = cells[index];
        return c.group?.(row) ?? (typeof value === "string" || typeof value === "number" ? String(value) : "");
      }),
    };
  });
  return <RecordViews rows={records} boardBy={boardBy} pageSearch={pageSearch}
    columns={columns.map(({ id, header, label, sortKey, headerClassName, cellClassName, stopRowClick, group }) => ({
      id, header, label: label ?? (typeof header === "string" && header ? header : "Actions"),
      sortKey, headerClassName, cellClassName, stopRowClick, grouped: !!group,
    }))} />;
}

export function RecordRows({ rows, columns, rowHrefs, rowKeys, stopClickColumnIndexes, groups = [],
  boardIndex, statusIndex, pageSearch, ...empty }: ComponentProps<typeof SimpleTable> & {
    groups?: number[];
    boardIndex?: number;
    statusIndex?: number;
    pageSearch?: boolean;
  }) {
  const data = rows.map((cells, i) => ({ cells, id: rowKeys?.[i] ?? String(i), href: rowHrefs?.[i] }));
  return <RecordList<(typeof data)[number]> rows={data} getRowKey={row => row.id} getRowHref={row => row.href}
    boardBy={boardIndex === undefined ? undefined : String(boardIndex)} pageSearch={pageSearch} {...empty}
    columns={columns.map((label, i) => ({
      id: String(i), header: label || "Actions", cell: row => {
        const value = row.cells[i];
        return i === statusIndex && typeof value === "string"
          ? <StatusBadge label={labelFor(value)} tone={toneFor(value)} /> : value;
      },
      group: groups.includes(i) ? row => {
        const value = String(row.cells[i] ?? "—");
        return i === statusIndex ? labelFor(value) : value;
      } : undefined,
      stopRowClick: stopClickColumnIndexes?.includes(i),
    }))} />;
}
