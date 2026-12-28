import type { ReactNode } from "react";
import { Ellipsis } from "lucide-react";
import { Button } from "../form-controls";

export const control = "min-h-9 min-w-0 rounded-md border border-border bg-card px-3 text-sm hover:border-blue-400 focus-visible:outline-blue-600 disabled:opacity-50";
export type Option = { id: string; label: string };
export type ViewState = { loading?: boolean; error?: string };

export function ViewMessage({ loading, error }: ViewState) {
  if (error) return <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">{error}</p>;
  return loading ? <p role="status" className="p-4 text-sm text-muted">Loading…</p> : null;
}

export function PageToolbar({ title, children }: { title: string; children?: ReactNode }) {
  return <header className="flex flex-wrap items-center gap-2 border-b border-border pb-3">
    <h1 className="mr-auto break-words text-xl font-semibold">{title}</h1>
    {children}
  </header>;
}

export function ViewSwitcher({ views, current, onChange }: {
  views: readonly Option[]; current: string; onChange: (id: string) => void;
}) {
  return <div role="group" aria-label="View" className="flex flex-wrap gap-1">
    {views.map(view => <button type="button" key={view.id} aria-pressed={current === view.id}
      onClick={() => onChange(view.id)} className={control + " aria-pressed:border-blue-600 aria-pressed:bg-blue-50 aria-pressed:text-blue-800"}>
      {view.label}
    </button>)}
  </div>;
}

export function StatusBar({ stages, current }: { stages: readonly Option[]; current: string }) {
  return <ol aria-label="Status" className="flex max-w-full overflow-x-auto rounded-md border border-border text-sm">
    {stages.map(stage => <li key={stage.id} aria-current={stage.id === current ? "step" : undefined}
      className="shrink-0 border-r border-border px-3 py-2 last:border-0 aria-[current=step]:bg-blue-700 aria-[current=step]:font-semibold aria-[current=step]:text-white">
      {stage.label}
    </li>)}
  </ol>;
}

export function SmartButton({ label, count, onClick }: { label: string; count?: number; onClick: () => void }) {
  return <button type="button" className={control} onClick={onClick}>
    <strong className="text-blue-700">{count}</strong> {label}
  </button>;
}

export type RecordAction = Option & { run: () => void | Promise<void>; disabled?: boolean };

export function RecordActionMenu({ actions, label = "Actions" }: { actions: RecordAction[]; label?: string }) {
  if (!actions.length) return null;
  return <details className="group" onKeyDown={e => {
    if (e.key === "Escape") {
      e.currentTarget.open = false;
      e.currentTarget.querySelector("summary")?.focus();
    }
  }}>
    <summary aria-label={label} className="inline-flex cursor-pointer rounded-md p-2 hover:bg-blue-50">
      <Ellipsis aria-hidden size={18} />
    </summary>
    <div className="flex flex-wrap gap-1">
      {actions.map(action => <Button key={action.id} type="button" tone="ghost" disabled={action.disabled}
        className="h-9! whitespace-nowrap" onClick={async e => {
          const menu = e.currentTarget.closest("details");
          if (menu) menu.open = false;
          await action.run();
        }}>{action.label}</Button>)}
    </div>
  </details>;
}

export function ActivityTimeline({ entries }: {
  entries: readonly { id: string; heading: ReactNode; time: ReactNode; content: ReactNode }[];
}) {
  return <ol aria-label="Activity" className="ml-2 border-l border-border pl-4 text-sm">
    {entries.map(item => <li key={item.id} className="relative pb-5">
      <span aria-hidden className="absolute top-1.5 -left-[21px] size-2 rounded-full bg-blue-600" />
      <div className="flex flex-wrap justify-between gap-1"><strong>{item.heading}</strong>
        <span className="text-xs text-muted">{item.time}</span></div>
      <div className="mt-1 break-words">{item.content}</div>
    </li>)}
  </ol>;
}
