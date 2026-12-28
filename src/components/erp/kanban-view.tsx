import { useRef, useState, type ReactNode } from "react";
import { EmptyState } from "../ui";
import { control, PageToolbar, RecordActionMenu, ViewMessage, type Option, type RecordAction, type ViewState } from "./record";

type Result = { ok: true } | { ok: false; message: string };
export type Transition<T> = {
  canMove: (row: T, target: string) => boolean;
  validate: (row: T, target: string) => Result | Promise<Result>;
  // Adapter must await the authorized server operation and refresh the supplied rows.
  mutate: (row: T, target: string) => Promise<Result>;
};

type BoardProps<T> = ViewState & {
  title?: string;
  toolbar?: ReactNode;
  beforeRows?: ReactNode;
  columns: readonly Option[];
  rows: readonly T[];
  getRowKey: (row: T) => string;
  stage: (row: T) => string;
  card: (row: T) => { title: string; subtitle?: ReactNode; status?: ReactNode; fields?: ReactNode; actions?: RecordAction[] };
  transition?: Transition<T>;
};

export function KanbanView<T>({ title, toolbar, beforeRows, columns, rows, stage, card, getRowKey, transition, loading, error }: BoardProps<T>) {
  const dragging = useRef<string | null>(null);
  const locked = useRef(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");
  const lanes = new Map(columns.map(column => [column.id, [] as T[]]));
  const unmatched: T[] = [];
  for (const row of rows) (lanes.get(stage(row)) ?? unmatched).push(row);

  async function move(id: string, target: string) {
    if (locked.current || !transition || !lanes.has(target)) return;
    const row = rows.find(item => getRowKey(item) === id);
    if (row === undefined || stage(row) === target) return;
    locked.current = true;
    setPending(true);
    setFailure("");
    try {
      if (!transition.canMove(row, target)) {
        setFailure("You cannot move this card to that stage.");
        return;
      }
      const check = await transition.validate(row, target);
      const result = check.ok ? await transition.mutate(row, target) : check;
      if (!result.ok) setFailure(result.message || "Move failed.");
    } catch {
      setFailure("Could not confirm this move. Refresh to check the current stage.");
    } finally {
      locked.current = false;
      setPending(false);
    }
  }

  function renderCard(row: T) {
    const id = getRowKey(row);
    const info = card(row);
    const targets = columns.filter(c => c.id !== stage(row) && transition?.canMove(row, c.id));
    return <article key={id} draggable={!!targets.length && !pending}
      onDragStart={e => {
        dragging.current = id;
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", id);
      }}
      onDragEnd={() => { dragging.current = null; }}
      className="space-y-2 rounded-md border border-border bg-card p-3 text-sm shadow-sm [&[draggable=true]]:cursor-grab">
      <div className="flex flex-wrap items-start justify-between gap-1">
        <h3 className="min-w-0 break-words font-semibold">{info.title}</h3>{info.status}
      </div>
      {info.subtitle && <div className="text-muted">{info.subtitle}</div>}
      {info.fields}
      <div className="flex flex-wrap items-center justify-between gap-1">
        {!!targets.length && <select className={control} disabled={pending} aria-label={"Move " + info.title} value=""
          onChange={e => void move(id, e.target.value)}>
          <option value="" disabled>Move to…</option>
          {targets.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>}
        {info.actions && <RecordActionMenu actions={info.actions} label={"Actions for " + info.title} />}
      </div>
    </article>;
  }

  return <section className="min-w-0 space-y-3">
    {title ? <PageToolbar title={title}>{toolbar}</PageToolbar> : <div className="flex flex-wrap gap-2">{toolbar}</div>}
    {beforeRows}
    <ViewMessage loading={loading} error={error || failure} />
    {pending && <p role="status">Checking move…</p>}
    {!loading && !error && (!rows.length ? <EmptyState title="No cards" /> :
      <div className="flex snap-x gap-3 overflow-x-auto pb-3" aria-busy={pending}>
        {columns.map(column => {
          const items = lanes.get(column.id)!;
          return <section key={column.id} aria-label={column.label}
            className="w-[min(88%,20rem)] shrink-0 snap-start space-y-2 rounded-lg bg-slate-100 p-2"
            onDragOver={e => { if (!pending && dragging.current !== null) e.preventDefault(); }}
            onDrop={e => {
              e.preventDefault();
              const id = dragging.current;
              dragging.current = null;
              if (id !== null) void move(id, column.id);
            }}>
            <h2 className="flex justify-between border-b border-border p-2 text-sm font-semibold">
              {column.label}<span className="text-muted">{items.length}</span>
            </h2>
            {items.length ? items.map(renderCard) : <p className="p-2 text-sm text-muted">No cards</p>}
          </section>;
        })}
        {!!unmatched.length && <section className="w-72 shrink-0 space-y-2"><h2>Other</h2>{unmatched.map(renderCard)}</section>}
      </div>)}
  </section>;
}
