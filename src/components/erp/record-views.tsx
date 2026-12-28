"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { ListView } from "./list-view";
import { KanbanView } from "./kanban-view";
import { control, ViewSwitcher } from "./record";

type RecordRow = { id: string; href?: string; cells: ReactNode[]; labels: string[] };
type RecordColumn = {
  id: string; header: ReactNode; label: string; grouped: boolean; sortKey?: string;
  headerClassName?: string; cellClassName?: string; stopRowClick?: boolean;
};

export function RecordViews({ rows, columns, boardBy, pageSearch }: {
  rows: RecordRow[]; columns: RecordColumn[]; boardBy?: string; pageSearch?: boolean;
}) {
  const path = usePathname();
  const query = Object.fromEntries(useSearchParams());
  const [view, setView] = useState("list");
  const [term, setTerm] = useState("");
  const search = term.toLowerCase().trim();
  const visible = search ? rows.filter(row => row.labels.some(value => value.toLowerCase().includes(search))) : rows;
  const lane = columns.findIndex(c => c.id === boardBy && c.grouped);
  const stage = (row: RecordRow) => row.labels[lane] || "—";
  const lanes = Array.from(new Set(visible.map(stage))).map(id => ({ id, label: id }));
  const getRowKey = (row: RecordRow) => row.id;
  const toolbar = <>
    {pageSearch && <input type="search" aria-label="Search this page" placeholder="Search this page"
      className={control + " max-w-full"} value={term} onChange={e => setTerm(e.target.value)} />}
    {lane >= 0 && <ViewSwitcher current={view} onChange={setView}
      views={[{ id: "list", label: "List" }, { id: "kanban", label: "Kanban" }]} />}
  </>;
  if (lane >= 0 && view === "kanban") {
    return <KanbanView toolbar={toolbar} columns={lanes} rows={visible} stage={stage} getRowKey={getRowKey}
      beforeRows={<p className="text-xs text-muted">Grouped by {columns[lane].label.toLowerCase()} on this page</p>}
      card={row => ({
        title: row.labels[0] || columns[0].label,
        status: row.cells[lane],
        fields: <>
          {row.href && <Link href={row.href} prefetch={false} className="inline-block font-medium text-blue-700 hover:underline">Open record</Link>}
          <dl className="space-y-1">
            {columns.map((c, i) => i === lane || (i === 0 && row.labels[0]) ? null :
              <div key={c.id} className="flex flex-wrap items-baseline justify-between gap-x-2">
                <dt className="text-xs text-muted">{c.label}</dt>
                <dd className="min-w-0 break-words">{row.cells[i]}</dd>
              </div>)}
          </dl>
        </>,
      })} />;
  }
  return <ListView<RecordRow> path={path} query={query} search={false} rows={visible}
    selectable getRowKey={getRowKey} getRowHref={row => row.href} toolbar={toolbar}
    columns={columns.map(({ grouped, ...column }, i) => ({
      ...column,
      group: grouped ? row => row.labels[i] || "—" : undefined,
      cell: row => i === 0 && row.href && typeof row.cells[i] === "string"
        ? <Link href={row.href} prefetch={false} className="font-medium text-blue-700 hover:underline">{row.cells[i]}</Link>
        : row.cells[i],
    }))} />;
}
