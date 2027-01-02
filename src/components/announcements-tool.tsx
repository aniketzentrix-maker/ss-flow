"use client";

import { Megaphone, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { announcementEmployees, announcementInbox } from "@/modules/announcements/service";
import { toast } from "@/components/toast";
import { usePost } from "@/components/use-post";

type Inbox = Awaited<ReturnType<typeof announcementInbox>>;
type Employee = Awaited<ReturnType<typeof announcementEmployees>>[number];
const endpoint = "/api/v1/announcements";
const control = "w-full rounded-md border border-border bg-card p-2 text-sm";

export function AnnouncementsTool() {
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const [open, setOpen] = useState(false);
  const [composing, setComposing] = useState(false);
  const [hiding, setHiding] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const request = useRef<AbortController | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const count = inbox?.activeCount ?? 0;
  const highlighted = inbox?.items.find(item => !item.hidden);

  const refresh = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    try {
      const response = await fetch(endpoint, { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error("Could not load announcements.");
      const { data } = await response.json() as { data: Inbox };
      if (!controller.signal.aborted) {
        setInbox(data);
        setUnavailable(false);
      }
    } catch {
      if (!controller.signal.aborted) setUnavailable(true);
    }
  }, []);

  useEffect(() => {
    function whenVisible() {
      if (!document.hidden) void refresh();
    }
    const initial = window.setTimeout(whenVisible, 0);
    const timer = window.setInterval(whenVisible, 20_000);
    window.addEventListener("focus", whenVisible);
    document.addEventListener("visibilitychange", whenVisible);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
      window.removeEventListener("focus", whenVisible);
      document.removeEventListener("visibilitychange", whenVisible);
      request.current?.abort();
    };
  }, [refresh]);

  function closePanel() {
    setOpen(false);
    setComposing(false);
    trigger.current?.focus({ preventScroll: true });
  }

  async function hide(id: string) {
    if (hiding) return;
    setHiding(id);
    try {
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (!response.ok) throw new Error("Could not hide announcement.");
      request.current?.abort();
      setInbox(current => {
        if (!current || !current.items.some(item => item.id === id && !item.hidden)) return current;
        return {
          ...current, activeCount: Math.max(0, current.activeCount - 1),
          items: current.items.map(item => item.id === id ? { ...item, hidden: true } : item),
        };
      });
      await refresh();
    } catch {
      toast.error("Could not hide announcement. Please try again.");
    } finally {
      setHiding(null);
    }
  }

  return (
    <div className="flex h-full shrink-0" onKeyDown={event => {
      if (event.key === "Escape" && open) closePanel();
    }}>
      <span role="status" className="sr-only">{count ? `${count} active announcements` : ""}</span>
      <button ref={trigger} type="button" title="Announcements" aria-label={`Announcements${count ? " (" + count + ")" : ""}`}
        aria-expanded={open} aria-controls={open ? panelId : undefined}
        onClick={() => {
          if (open) closePanel();
          else { setOpen(true); void refresh(); }
        }}
        className={`relative grid h-full w-8 place-items-center border-s border-border hover:bg-muted/20 hover:text-accent sm:w-10 ${count ? "bg-amber-50 text-amber-900" : "text-muted"}`}>
        <Megaphone size={17} aria-hidden />
        {!!count && <span className="absolute right-0.5 top-0.5 rounded-full bg-amber-200 px-1 text-[9px] font-bold leading-3 text-amber-950">
          {count > 99 ? "99+" : count}
        </span>}
      </button>

      {!open && highlighted && (
        <section aria-label="Highlighted announcement" className="absolute right-2 bottom-full z-10 mb-2 w-[min(23rem,calc(100vw-1rem))] rounded-lg border border-amber-200 border-l-4 border-l-amber-500 bg-card p-3 shadow-lg lg:right-auto lg:left-3">
          <div className="flex items-start gap-2">
            <Megaphone size={16} className="mt-0.5 shrink-0 text-amber-700" aria-hidden />
            <div className="min-w-0 flex-1">
              <h2 className="break-words text-sm font-semibold">{highlighted.title}</h2>
              <p className="text-xs text-muted">{highlighted.sender} · {highlighted.date}</p>
            </div>
            <button type="button" disabled={!!hiding} onClick={() => void hide(highlighted.id)}
              className="shrink-0 rounded px-2 py-1 text-xs font-medium text-muted hover:bg-muted/20 disabled:opacity-50">Hide</button>
          </div>
          <p className="mt-2 max-h-32 overflow-y-auto whitespace-pre-wrap break-words text-sm">{highlighted.message}</p>
          {count > 1 && <button type="button" onClick={() => setOpen(true)} className="mt-2 text-xs font-medium text-accent">View all announcements ({count})</button>}
        </section>
      )}

      {open && (
        <section id={panelId} aria-label="Announcements inbox" className="absolute right-2 bottom-full z-10 mb-2 w-[min(26rem,calc(100vw-1rem))] overflow-hidden rounded-xl border border-border bg-card shadow-lg">
          <header className="flex items-center gap-2 border-b border-border px-3 py-2">
            <h2 className="mr-auto font-semibold">Announcements</h2>
            {inbox?.canSend && !composing && <button type="button" className="btn-primary" onClick={() => setComposing(true)}>New</button>}
            <button type="button" aria-label="Close announcements" className="grid size-8 place-items-center rounded hover:bg-muted/20" onClick={closePanel}><X size={16} /></button>
          </header>
          <div className="max-h-[55dvh] overflow-y-auto overscroll-contain">
            {composing ? <ComposeAnnouncement cancel={() => setComposing(false)} sent={() => {
              setComposing(false);
              void refresh();
            }} /> : (
              <>
                {unavailable && <p role="alert" className="p-3 text-sm text-danger">Announcements are temporarily unavailable.</p>}
                {!inbox && !unavailable && <p className="p-3 text-sm text-muted">Loading announcements…</p>}
                {inbox && !inbox.items.length && <p className="p-3 text-sm text-muted">No announcements yet.</p>}
                {inbox?.items.map(item => (
                  <article key={item.id} className={`border-b border-border px-3 py-2.5 last:border-0 ${item.hidden ? "" : "bg-amber-50/70"}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="break-words text-sm font-semibold">{item.title}</h3>
                        <p className="text-xs text-muted">{item.sender} · {item.date}</p>
                      </div>
                      {item.hidden ? <span className="text-xs text-muted">Hidden</span> : (
                        <button type="button" disabled={!!hiding} onClick={() => void hide(item.id)}
                          className="shrink-0 rounded px-2 py-1 text-xs font-medium text-muted hover:bg-muted/20 disabled:opacity-50">Hide</button>
                      )}
                    </div>
                    <p className="mt-1 whitespace-pre-wrap break-words text-sm">{item.message}</p>
                  </article>
                ))}
              </>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

function ComposeAnnouncement({ cancel, sent }: { cancel: () => void; sent: () => void }) {
  const [employees, setEmployees] = useState<Employee[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const { post, pending, error } = usePost();

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(endpoint + "?employees=1", { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error();
        const { data } = await response.json() as { data: Employee[] };
        if (!controller.signal.aborted) setEmployees(data);
      } catch {
        if (!controller.signal.aborted) setLoadError(true);
      }
    })();
    return () => controller.abort();
  }, []);

  const visible = employees?.filter(employee => `${employee.name} ${employee.code}`.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <form className="grid gap-3 p-3 text-sm" onSubmit={async event => {
      event.preventDefault();
      if (pending || !selected.length) return;
      const form = new FormData(event.currentTarget);
      const result = await post<{ recipientCount: number }>(endpoint, {
        title: String(form.get("title") ?? ""), message: String(form.get("message") ?? ""), employeeIds: selected,
      }, { silent: true });
      if (result) {
        toast.success(`Announcement sent to ${result.recipientCount} ${result.recipientCount === 1 ? "employee" : "employees"}.`);
        sent();
      }
    }}>
      <label className="grid gap-1">Title<input name="title" maxLength={100} required className={control} /></label>
      <label className="grid gap-1">Message<textarea name="message" maxLength={2500} required rows={3} className={control} /></label>
      <fieldset className="min-w-0 space-y-2">
        <legend className="mb-1 font-medium">Recipients ({selected.length} selected)</legend>
        <input type="search" aria-label="Search employees" placeholder="Search name or code" value={search}
          className={control} onChange={event => setSearch(event.target.value)} />
        {loadError ? <p role="alert" className="text-danger">Could not load employees. Reopen the form to retry.</p>
          : !employees ? <p className="text-muted">Loading employees…</p>
          : !visible?.length ? <p className="text-muted">No matching employees.</p>
          : <div className="max-h-36 divide-y divide-border overflow-y-auto rounded-md border border-border">
            {visible.map(employee => (
              <label key={employee.id} className="flex items-center gap-2 px-2 py-1.5">
                <input type="checkbox" checked={selected.includes(employee.id)}
                  disabled={pending || (selected.length >= 250 && !selected.includes(employee.id))}
                  onChange={event => {
                    const checked = event.target.checked;
                    setSelected(current => checked ? [...current, employee.id] : current.filter(id => id !== employee.id));
                  }} />
                <span>{employee.name} <span className="text-xs text-muted">({employee.code})</span></span>
              </label>
            ))}
          </div>}
      </fieldset>
      {error && <p role="alert" className="text-danger">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" disabled={pending} className="btn-secondary" onClick={cancel}>Back</button>
        <button type="submit" disabled={pending || !selected.length} className="btn-primary">{pending ? "Sending…" : "Send announcement"}</button>
      </div>
    </form>
  );
}
