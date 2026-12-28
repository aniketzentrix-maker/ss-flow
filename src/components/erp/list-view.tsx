import Link from "next/link";
import { useState, type ReactNode } from "react";
import { DataTable, type DataTableColumn } from "../desk/data-table";
import { ListingPagination } from "../listing-pagination";
import { GroupBy, SearchBar, queryHref, type Query, type Filter } from "./search";
import { control, PageToolbar, RecordActionMenu, ViewMessage, type RecordAction, type ViewState } from "./record";

export type ListColumn<T> = Omit<DataTableColumn<T>, "header"> & {
  label: string;
  header?: ReactNode;
  sortKey?: string;
  group?: (row: T) => string;
};

type ListProps<T> = ViewState & {
  title?: string;
  toolbar?: ReactNode;
  beforeRows?: ReactNode;
  getRowHref?: (row: T) => string | undefined;
  path: string;
  query: Query;
  search?: boolean;
  fields?: readonly Filter[];
  columns: ListColumn<T>[];
  rows: T[];
  getRowKey: (row: T) => string;
  rowActions?: (row: T) => RecordAction[];
  bulkActions?: (rows: T[]) => RecordAction[];
  selectable?: boolean;
  pagination?: { page: number; pageSize: number; total: number; sizes?: number[] };
};

export function ListView<T>(props: ListProps<T>) {
  const { title, toolbar, search, fields, query, path, pagination, columns, loading, error } = props;
  const [hidden, setHidden] = useState<string[]>([]);
  const [group, setGroup] = useState("");
  const visible = columns.filter(c => !hidden.includes(c.id));
  const groups = columns.filter(c => c.group);
  return <section className="min-w-0 space-y-3">
    {title && <PageToolbar title={title}>{toolbar}</PageToolbar>}
    {props.beforeRows}
    {(search !== false || !!fields?.length) && <SearchBar {...{ path, query, fields, search }} />}
    <div className="flex flex-wrap items-start gap-2">
      {!title && toolbar}
      {!!groups.length && <GroupBy options={groups} current={group} onChange={setGroup} />}
      <details className={control}>
        <summary className="cursor-pointer py-2">Columns</summary>
        {columns.map(c => <label key={c.id} className="flex items-center gap-2 pb-2">
          <input type="checkbox" checked={!hidden.includes(c.id)} disabled={visible.length === 1 && visible[0] === c}
            onChange={e => setHidden(e.target.checked ? hidden.filter(id => id !== c.id) : [...hidden, c.id])} />
          {c.label}
        </label>)}
      </details>
    </div>
    {loading || error ? <ViewMessage loading={loading} error={error} /> : <>
      <ListPage key={JSON.stringify([path, query, pagination?.page, pagination?.pageSize, props.rows.map(props.getRowKey)])}
        {...props} columns={visible} groupBy={groups.find(c => c.id === group)?.group} />
      {pagination && <ListingPagination {...pagination} filters={query} path={path} />}
    </>}
  </section>;
}

function ListPage<T>({ columns, path, query, rows, getRowKey, getRowHref, rowActions, bulkActions, selectable, groupBy }:
  ListProps<T> & { groupBy?: (row: T) => string }) {
  const [checked, setChecked] = useState<string[]>([]);
  const selected = rows.filter(row => checked.includes(getRowKey(row)));
  const tableColumns: DataTableColumn<T>[] = columns.map(({ label, sortKey, ...column }) => {
    const sorted = query.sort === sortKey;
    const dir = sorted && query.dir === "asc" ? "desc" : "asc";
    return { ...column, cellClassName: "py-2! " + (column.cellClassName ?? ""),
      header: sortKey ? <Link className="text-blue-700" href={queryHref(path, query, { sort: sortKey, dir })}>
        {label} {sorted ? (query.dir === "desc" ? "↓" : "↑") : "↕"}
      </Link> : column.header ?? label };
  });
  if (selectable || bulkActions) tableColumns.unshift({
    id: "_select", header: "Select", stopRowClick: true,
    cell: row => {
      const id = getRowKey(row);
      return <input type="checkbox" aria-label={"Select " + id} checked={checked.includes(id)}
        onChange={e => setChecked(e.target.checked ? [...checked, id] : checked.filter(key => key !== id))} />;
    }
  });
  if (rowActions) tableColumns.push({ id: "_actions", header: "Actions", stopRowClick: true,
    cell: row => <RecordActionMenu label={"Actions for " + getRowKey(row)} actions={rowActions(row)} /> });
  const groups = new Map<string, T[]>();
  if (groupBy) for (const row of rows) {
    const label = groupBy(row);
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label)!.push(row);
  }
  const table = (items: T[]) => <DataTable rows={items} columns={tableColumns} getRowKey={getRowKey} getRowHref={getRowHref} />;
  return <>
    {!!rows.length && (selectable || bulkActions) && <div className="flex flex-wrap items-center gap-2 text-sm">
      <label><input type="checkbox" checked={selected.length === rows.length}
        onChange={e => setChecked(e.target.checked ? rows.map(getRowKey) : [])} /> Select page</label>
      <span aria-live="polite">{selected.length} selected</span>
      {!!selected.length && bulkActions && <RecordActionMenu label="Bulk actions" actions={bulkActions(selected)} />}
    </div>}
    {groups.size ? Array.from(groups, ([label, items]) => <details key={label} open>
      <summary className="cursor-pointer py-2 text-sm font-semibold">{label} ({items.length})</summary>
      {table(items)}
    </details>) : table(rows)}
  </>;
}
