"use client";

import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import { Bookmark, Clipboard, Star } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "@/components/toast";
import { usePost } from "@/components/use-post";
import { LEAD_PRIORITIES, leadPriorityLabel } from "@/modules/leads/status";

import { leadViewQuery, type SavedView } from "@/modules/leads/views";

type BrowserView = Pick<SavedView, "name" | "query">;

export function SaveLead({ id, number, saved }: { id: string; number: string; saved: boolean }) {
  const { pending, post } = usePost();
  const label = saved ? "Remove from saved leads" : "Save lead";
  return (
    <button type="button" aria-pressed={saved} aria-label={label + " " + number} title={label}
      disabled={pending} className="rounded p-1 text-slate-400 hover:bg-amber-50 hover:text-amber-600 aria-pressed:text-amber-500 disabled:opacity-50"
      onKeyDown={event => event.stopPropagation()}
      onClick={async event => {
        event.stopPropagation();
        const result = await post<{ saved: boolean }>("/api/v1/leads/saved", { leadId: id, saved: !saved }, { silent: true });
        if (result) toast.success(result.saved ? "Lead saved." : "Removed from saved leads.");
      }}>
      <Star size={17} fill={saved ? "currentColor" : "none"} />
    </button>
  );
}

export function SavedLeadViews({ userId, views }: { userId: string; views: SavedView[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const dialog = useRef<HTMLDialogElement>(null);
  const [local, setLocal] = useState<BrowserView[]>([]);
  const [importing, setImporting] = useState<BrowserView | null>(null);
  const { post, pending } = usePost();
  const key = "lead-views:" + userId;

  function open() {
    setImporting(null);
    try {
      const stored = JSON.parse(localStorage.getItem(key) ?? "[]");
      setLocal(stored.filter((view: BrowserView) =>
        typeof view?.name === "string" && typeof view.query === "string"));
    } catch {
      toast.error("Could not load older browser views.");
    }
    dialog.current?.showModal();
  }

  function forget(view: BrowserView) {
    try {
      const remaining = local.filter(item => item !== view);
      localStorage.setItem(key, JSON.stringify(remaining));
      setLocal(remaining);
      if (view === importing) setImporting(null);
    } catch {
      toast.error("Could not remove browser view.");
    }
  }

  function apply(view: BrowserView) {
    const query = leadViewQuery(view.query);
    if (query === null) return toast.error("This view has invalid filters.");
    dialog.current?.close();
    router.push("/leads?" + query);
  }

  return (
    <>
      <button type="button" onClick={open} className="flex h-9 items-center gap-2 rounded-md border border-border bg-card px-3 text-sm">
        <Bookmark size={15} /> Saved views
      </button>
      <dialog ref={dialog} className="m-auto w-[min(94vw,28rem)] rounded-xl bg-card p-5 text-sm shadow-xl backdrop:bg-black/40" aria-label="Saved lead views">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold">My saved views</h2>
          <button type="button" onClick={() => dialog.current?.close()}>Close</button>
        </div>
        {views.map(view => (
          <div key={view.id} className="flex items-center justify-between gap-3 border-t border-border py-3">
            <button className="break-all text-left font-medium text-accent" onClick={() => apply(view)}>{view.name}</button>
            <button disabled={pending} className="text-danger" onClick={() => post("/api/v1/leads/views", { action: "remove", id: view.id }, { silent: true })}>Remove</button>
          </div>
        ))}
        {local.length > 0 && <h3 className="py-2 font-semibold">Only in this browser</h3>}
        {local.map(view => (
          <div key={view.name} className="flex items-center gap-3 border-t border-border py-3">
            <button className="mr-auto break-all text-left text-accent" onClick={() => apply(view)}>{view.name}</button>
            <button disabled={pending} onClick={() => setImporting(view)}>Import</button>
            <button disabled={pending} className="text-danger" onClick={() => forget(view)}>Remove</button>
          </div>
        ))}
        <form key={importing?.name ?? ""} className="grid gap-3 border-t border-border pt-4" onSubmit={async event => {
          event.preventDefault();
          const form = event.currentTarget;
          const name = String(new FormData(form).get("name")).trim();
          const query = leadViewQuery(importing?.query ?? params.toString());
          if (!name || query === null) return toast.error("Check the name and filters.");
          const result = await post("/api/v1/leads/views", { action: "save", name, query }, { silent: true });
          if (result) {
            if (importing) forget(importing);
            form.reset();
            toast.success("View saved.");
          }
        }}>
          <label htmlFor="view-name">{importing ? "Import browser view" : "Save current view"}</label>
          <input id="view-name" name="name" required maxLength={60} defaultValue={importing?.name} placeholder="View name" className="rounded-lg border border-border p-2" />
          <button disabled={pending} className="btn-primary">{pending ? "Saving…" : "Save view"}</button>
          {importing && <button type="button" disabled={pending} onClick={() => setImporting(null)}>Cancel import</button>}
        </form>
      </dialog>
    </>
  );
}

const Selection = createContext<{ selected: Set<string>; toggle: (id: string) => void } | null>(null);

export function LeadCheckbox({ id, number }: { id: string; number: string }) {
  const selection = useContext(Selection);
  if (!selection) return null;
  return (
    <input type="checkbox" aria-label={"Select " + number} checked={selection.selected.has(id)}
      className="size-4 accent-blue-600" onKeyDown={event => event.stopPropagation()}
      onChange={() => selection.toggle(id)} />
  );
}

type SelectedLead = { id: string; number: string; plantId: string; status: string; version: string };
type Employee = { id: string; name: string; plantId: string };

function BulkActions({ rows: selected, employees, clear }: {
  rows: SelectedLead[];
  employees: Employee[];
  clear: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [action, setAction] = useState<"priority" | "assigneeId">("priority");
  const { post, pending, error } = usePost();
  const rows = selected.filter(row => !["DRAFT", "DISCARDED", "CONVERTED"].includes(row.status));
  const skipped = selected.length - rows.length;
  const summary = skipped ? `${rows.length} eligible · ${skipped} skipped (draft, discarded or converted)` : "";
  const plantId = rows[0]?.plantId;
  const samePlant = rows.every(row => row.plantId === plantId);
  const options = employees.filter(employee => employee.plantId === plantId);
  const canAssign = rows.length > 0 && samePlant && options.length > 0;
  const assigning = action === "assigneeId";
  return (
    <>
      <button disabled={!canAssign} className="btn-primary disabled:opacity-50" onClick={() => {
        setAction("assigneeId");
        dialog.current?.showModal();
      }}>Assign leads</button>
      <button disabled={!rows.length} className="btn-secondary disabled:opacity-50" onClick={() => {
        setAction("priority");
        dialog.current?.showModal();
      }}>Change priority</button>
      {summary && <span className="text-muted">{summary}</span>}
      {rows.length > 0 && !canAssign && (
        <span className="text-muted">{samePlant ? "No employees available for this plant." : "Select one plant to assign leads."}</span>
      )}
      <dialog ref={dialog} aria-label="Edit selected leads" className="m-auto w-[min(94vw,26rem)] rounded-xl bg-card p-5 shadow-xl backdrop:bg-black/40"
        onCancel={event => { if (pending) event.preventDefault(); }}>
        <form className="grid gap-4" onSubmit={async event => {
          event.preventDefault();
          if (pending || !rows.length || (assigning && !canAssign)) return;
          const value = new FormData(event.currentTarget).get("value");
          const result = await post<{ count: number }>("/api/v1/leads/bulk", {
            rows: rows.map(({ id, version }) => ({ id, version })),
            change: { [action]: value },
          }, { silent: true });
          if (result) {
            toast.success(result.count ? `Updated ${result.count} of ${rows.length} selected leads.` : "Selected leads already match.");
            dialog.current?.close();
            clear();
          }
        }}>
          <h2 className="text-lg font-semibold">{assigning ? "Assign leads" : "Change priority"} ({rows.length})</h2>
          {summary && <p className="text-muted">{summary}</p>}
          <p className="max-h-28 overflow-y-auto break-words text-muted">{rows.map(row => row.number).join(", ")}</p>
          <label className="grid gap-1">{assigning ? "Assign to" : "New priority"}
            <select key={action} required name="value" defaultValue="" className="h-10 rounded-md border border-border bg-card px-2">
              <option value="" disabled>Choose {assigning ? "employee" : "priority"}</option>
              {assigning
                ? options.map(employee => <option key={employee.id} value={employee.id}>{employee.name}</option>)
                : LEAD_PRIORITIES.map(priority => <option key={priority} value={priority}>{leadPriorityLabel(priority)}</option>)}
            </select>
          </label>
          {error && <p role="alert" className="text-danger">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" disabled={pending} className="btn-secondary" onClick={() => dialog.current?.close()}>Cancel</button>
            <button disabled={pending} className="btn-primary">{pending ? "Saving…" : `Apply to ${rows.length} ${rows.length === 1 ? "lead" : "leads"}`}</button>
          </div>
        </form>
      </dialog>
    </>
  );
}

export function LeadSelection({ rows, employees, children }: {
  rows: SelectedLead[];
  employees?: Employee[];
  children: ReactNode;
}) {
  const [selected, setSelected] = useState(new Set<string>());
  function toggle(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(rows.filter(row => selected.has(row.id)).map(row => row.number).join("\n"));
      toast.success("Lead numbers copied.");
    } catch {
      toast.error("Clipboard access unavailable.");
    }
  }
  return (
    <Selection.Provider value={{ selected, toggle }}>
      {rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" className="size-4 accent-blue-600" checked={selected.size === rows.length}
              ref={node => { if (node) node.indeterminate = selected.size > 0 && selected.size < rows.length; }}
              onChange={event => setSelected(new Set(event.target.checked ? rows.map(row => row.id) : []))} />
            Select page
          </label>
          {selected.size > 0 && <>
            <span>{selected.size} selected</span>
            {employees && <BulkActions rows={rows.filter(row => selected.has(row.id))}
              employees={employees} clear={() => setSelected(new Set())} />}
            <button className="flex items-center gap-1 text-accent" onClick={copy}><Clipboard size={15} /> Copy lead numbers</button>
            <button onClick={() => setSelected(new Set())}>Clear selection</button>
          </>}
        </div>
      )}
      {children}
    </Selection.Provider>
  );
}
