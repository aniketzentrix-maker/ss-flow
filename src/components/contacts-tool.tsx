"use client";

import Link from "next/link";
import { ChevronLeft, ChevronRight, ContactRound, MessageSquareText, Pencil, Plus, Search, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { usePost } from "@/components/use-post";
import { formatDate } from "@/lib/format";
import type { ContactRow, ContactSource, listContacts } from "@/modules/contacts/service";

type Directory = Awaited<ReturnType<typeof listContacts>>;
type DiscussionHistory = Awaited<ReturnType<typeof import("@/modules/contacts/service").listContactHistory>>;
type PersonContactSource = "employees" | "suppliers";
type Filter = ContactSource | "all";
const endpoint = "/api/v1/contacts";
const labels: Record<Filter, string> = {
  all: "All", saved: "My contacts", leads: "Leads", employees: "Employees", suppliers: "Suppliers",
};
const inputClass = "w-full rounded-md border border-border bg-card px-3 py-2 text-sm";

export function ContactsTool() {
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<Directory | null>(null);
  const [visibleSources, setVisibleSources] = useState<ContactSource[]>([]);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<ContactRow | "new" | null>(null);
  const [discussing, setDiscussing] = useState<ContactRow | null>(null);
  const [historyContact, setHistoryContact] = useState<ContactRow | null>(null);
  const [history, setHistory] = useState<DiscussionHistory | null>(null);
  const [historyError, setHistoryError] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (open && !editing) panel.current?.focus({ preventScroll: true });
  }, [open, editing]);

  useEffect(() => {
    if (!open || editing || discussing || historyContact) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ source, page: String(page), q: query });
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`${endpoint}?${params}`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error();
        const result = await response.json() as { data: Directory };
        if (!controller.signal.aborted) {
          setData(result.data);
          setVisibleSources(result.data.sources);
        }
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }, query ? 200 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [open, editing, discussing, historyContact, source, page, query, revision]);

  useEffect(() => {
    if (!open || !historyContact) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(`${endpoint}/discussions`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ source: historyContact.source, contactId: historyContact.id }),
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const result = await response.json() as { data: DiscussionHistory };
        if (!controller.signal.aborted) {
          setHistory(result.data);
          setHistoryError(false);
        }
      } catch {
        if (!controller.signal.aborted) setHistoryError(true);
      }
    })();
    return () => controller.abort();
  }, [open, historyContact, revision]);

  function loadPage(next: number) {
    setPage(next);
    setFailed(false);
    setData(null);
  }

  function close() {
    setOpen(false);
    setEditing(null);
    setDiscussing(null);
    setHistoryContact(null);
    setHistory(null);
    setHistoryError(false);
    setSource("all");
    setQuery("");
    loadPage(1);
    trigger.current?.focus({ preventScroll: true });
  }

  function saved() {
    setSource("saved");
    setQuery("");
    loadPage(1);
    setEditing(null);
    setRevision(value => value + 1);
  }

  const currentGroup = source === "all" ? undefined : data?.groups[0];

  return (
    <div className="flex h-full shrink-0" onKeyDown={event => {
      if (open && event.key === "Escape") {
        event.stopPropagation();
        if (editing) setEditing(null);
        else close();
      }
    }}>
      <button ref={trigger} type="button" aria-label="Contacts" title="Contacts"
        aria-expanded={open} aria-controls={open ? panelId : undefined}
        onClick={() => open ? close() : setOpen(true)}
        className="inline-flex h-full min-w-8 items-center justify-center gap-1.5 border-e border-border px-2 text-xs font-medium text-muted hover:bg-muted/20 hover:text-accent aria-expanded:bg-accent/10 aria-expanded:text-accent sm:min-w-10 lg:border-s lg:border-e-0">
        <ContactRound size={16} aria-hidden />
        <span className="hidden sm:inline">Contacts</span>
      </button>
      {open && (
        <section ref={panel} id={panelId} tabIndex={-1} aria-labelledby={panelId + "-title"}
          className="fixed top-[4.25rem] bottom-28 left-2 z-20 flex w-[min(25rem,calc(100vw-1rem))] flex-col overflow-hidden rounded-xl border border-border bg-card shadow-lg outline-none lg:bottom-12 lg:left-3 [@media(max-height:480px)]:top-2">
          <header className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2 sm:px-4">
            <h2 id={panelId + "-title"} className="mr-auto font-semibold">{editing ? editing === "new" ? "Add contact" : "Edit contact" : discussing ? "Record discussion" : historyContact ? "Discussion history" : "Contacts"}</h2>
            {!editing && !discussing && !historyContact && <button type="button" className="btn-primary" onClick={() => setEditing("new")}><Plus size={15} aria-hidden /> Add contact</button>}
            <button type="button" aria-label="Close contacts" className="grid size-8 place-items-center rounded hover:bg-muted/20"
              onClick={close}><X size={16} aria-hidden /></button>
          </header>
          {historyContact ? (
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              <div className="border-b border-border px-3 py-3 sm:px-4">
                <p className="font-medium">{historyContact.name}</p>
                {historyContact.phone && <a className="text-sm text-accent" href={`tel:${historyContact.phone.replace(/[^+\d]/g, "")}`}>{historyContact.phone}</a>}
              </div>
              {historyError ? (
                <div className="flex items-center justify-between gap-2 p-3 text-sm">
                  <p role="alert" className="text-danger">Could not load discussion history.</p>
                  <button type="button" className="btn-secondary" onClick={() => { setHistoryError(false); setHistory(null); setRevision(value => value + 1); }}>Retry</button>
                </div>
              ) : !history ? <p className="p-3 text-sm text-muted" role="status">Loading history…</p>
                : !history.items.length ? <p className="p-3 text-sm text-muted">No saved discussions yet.</p>
                  : <ol className="divide-y divide-border">{history.items.map(item => (
                    <li key={item.id} className="space-y-1 px-3 py-3 text-sm sm:px-4">
                      <h3 className="font-semibold">{item.subject}</h3>
                      <p className="whitespace-pre-wrap break-words">{item.description}</p>
                      <p className="text-xs text-muted">{formatDate(item.date)} · {item.employee}</p>
                    </li>
                  ))}</ol>}
            </div>
          ) : discussing ? (
            <DiscussionEditor key={discussing.id} contact={discussing} cancel={() => setDiscussing(null)}
              saved={() => { setDiscussing(null); setRevision(value => value + 1); }} />
          ) : editing ? (
            <ContactEditor contact={editing === "new" ? undefined : editing} cancel={() => setEditing(null)} saved={saved} />
          ) : (
            <>
              <div className="flex shrink-0 items-center gap-2 border-b border-border p-3 sm:px-4">
                <div className="relative min-w-0 flex-1">
                  <Search size={15} className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
                  <input type="search" aria-label="Search contacts" placeholder="Search name or phone"
                    maxLength={160} value={query} className={`${inputClass} ps-8`}
                    onChange={event => { setQuery(event.target.value); loadPage(1); }} />
                </div>
                <select aria-label="Contact category" value={source}
                  className="max-w-[43%] rounded-md border border-border bg-card px-2 py-2 text-sm"
                  onChange={event => { setSource(event.target.value as Filter); loadPage(1); }}>
                  <option value="all">All</option>
                  {visibleSources.map(kind => <option key={kind} value={kind}>{labels[kind]}</option>)}
                </select>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain" aria-busy={!data && !failed}>
                {data?.groups.some(group => group.unavailable) && (
                  <p role="status" className="border-b border-border px-3 py-2 text-sm text-danger">
                    My contacts is temporarily unavailable.
                  </p>
                )}
                {failed ? (
                  <div className="flex items-center justify-between gap-2 p-3 text-sm">
                    <p role="alert" className="text-danger">Could not load contacts.</p>
                    <button type="button" className="btn-secondary"
                      onClick={() => { setFailed(false); setRevision(value => value + 1); }}>Retry</button>
                  </div>
                ) : !data ? (
                  <p className="p-3 text-sm text-muted" role="status">Loading contacts…</p>
                ) : !data.groups.some(group => group.rows.length) ? (
                  <p className="p-3 text-sm text-muted" role="status">{query.trim() ? "No matching contacts." : "No contacts yet."}</p>
                ) : data.groups.filter(group => group.rows.length > 0).map(group => (
                  <section key={group.source} aria-label={labels[group.source]}>
                    {source === "all" && (
                      <div className="flex items-center justify-between gap-2 border-y border-border bg-muted/10 px-3 py-1.5">
                        <h3 className="text-xs font-semibold text-muted">{labels[group.source]}</h3>
                        {group.rows.length < group.total && (
                          <button type="button" className="text-xs font-medium text-accent hover:underline"
                            aria-label={`View all ${labels[group.source].toLowerCase()}`}
                            onClick={() => { setSource(group.source); loadPage(1); }}>View all ({group.total})</button>
                        )}
                      </div>
                    )}
                    <ul className="divide-y divide-border">
                      {group.rows.map(row => <ContactItem key={row.source + row.id} row={row} edit={setEditing}
                        discuss={setDiscussing} history={contact => { setHistory(null); setHistoryError(false); setHistoryContact(contact); }}
                        onNavigate={close} />)}
                    </ul>
                  </section>
                ))}
              </div>
              {currentGroup && currentGroup.lastPage > 1 && (
                <footer className="flex shrink-0 items-center justify-between border-t border-border px-3 py-2 text-xs text-muted">
                  <button type="button" aria-label="Previous contacts page" className="btn-secondary"
                    disabled={currentGroup.page === 1} onClick={() => loadPage(currentGroup.page - 1)}><ChevronLeft size={15} /></button>
                  Page {currentGroup.page} of {currentGroup.lastPage}
                  <button type="button" aria-label="Next contacts page" className="btn-secondary"
                    disabled={currentGroup.page === currentGroup.lastPage} onClick={() => loadPage(currentGroup.page + 1)}><ChevronRight size={15} /></button>
                </footer>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}

function ContactItem({ row, edit, discuss, history, onNavigate }: {
  row: ContactRow;
  edit: (row: ContactRow) => void;
  discuss: (row: ContactRow) => void;
  history: (row: ContactRow) => void;
  onNavigate: () => void;
}) {
  const phone = row.phone?.trim() ?? "";
  const dial = phone.replace(/[^+\d]/g, "");
  const canDiscuss = row.source === "leads" ? !!row.href : !!row.canDiscuss;
  return (
    <li className="flex items-center gap-2 px-3 py-2 hover:bg-muted/10">
      <div className="min-w-0 flex-1 break-words text-sm">
        {canDiscuss ? <button type="button" onClick={() => discuss(row)}
          className="block text-left font-medium hover:text-accent hover:underline">{row.name}</button>
          : row.href ? <Link href={row.href} prefetch={false} onClick={onNavigate}
            className="font-medium hover:text-accent hover:underline">{row.name}</Link> : <p className="font-medium">{row.name}</p>}
        <div>
          {/^(?:\+)?\d+$/.test(dial) ? <a href={`tel:${dial}`} className="text-accent hover:underline">{phone}</a>
            : <span className="text-muted">No phone number</span>}
        </div>
      </div>
      {row.source !== "saved" && <>
        <button type="button" aria-label={`View discussion history for ${row.name}`} className="btn-ghost shrink-0"
          onClick={() => history(row)}><MessageSquareText size={15} aria-hidden /> History</button>
      </>}
      {canDiscuss && <>
        <button type="button" aria-label={`Record discussion with ${row.name}`} className="btn-ghost shrink-0"
          onClick={() => discuss(row)}><Plus size={15} aria-hidden /> Add</button>
      </>}
      {row.version && <button type="button" aria-label={`Edit ${row.name}`} className="btn-ghost" onClick={() => edit(row)}>
        <Pencil size={14} aria-hidden /> Edit
      </button>}
    </li>
  );
}

function DiscussionEditor({ contact, cancel, saved }: {
  contact: ContactRow;
  cancel: () => void;
  saved: () => void;
}) {
  const { post, pending, error } = usePost();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const isLead = contact.source === "leads";
    const result = await post(isLead ? endpoint : `${endpoint}/discussions`, isLead ? {
      leadId: contact.id,
      subject: form.get("subject"),
      date: form.get("date"),
      description: form.get("description"),
    } : {
      source: contact.source as PersonContactSource,
      contactId: contact.id,
      subject: form.get("subject"),
      date: form.get("date"),
      description: form.get("description"),
    }, { method: isLead ? "PUT" : "POST", silent: true });
    if (result) saved();
  }

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3 sm:p-4">
        <p className="rounded-md bg-muted/10 px-3 py-2 text-sm font-medium">{contact.name}</p>
        <label className="block space-y-1 text-sm">
          <span>Subject</span>
          <input name="subject" required maxLength={160} className={inputClass} placeholder="Topic discussed" />
        </label>
        <label className="block space-y-1 text-sm">
          <span>Date</span>
          <input name="date" type="date" required defaultValue={new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })} className={inputClass} />
        </label>
        <label className="block space-y-1 text-sm">
          <span>Description</span>
          <textarea name="description" required minLength={3} maxLength={2000} rows={7}
            className={inputClass} placeholder="What did you discuss?" />
        </label>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      </div>
      <div className="flex shrink-0 justify-end gap-2 border-t border-border p-3 sm:px-4">
        <button type="button" disabled={pending} className="btn-secondary" onClick={cancel}>Cancel</button>
        <button type="submit" disabled={pending} className="btn-primary">{pending ? "Saving…" : "Save discussion"}</button>
      </div>
    </form>
  );
}

function ContactEditor({ contact, cancel, saved }: { contact?: ContactRow; cancel: () => void; saved: () => void }) {
  const { post, pending, error } = usePost();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const fields = { name: form.get("name"), phone: form.get("phone") };
    const result = await post(endpoint, contact
      ? { action: "update", id: contact.id, version: contact.version, ...fields }
      : { action: "create", ...fields }, { silent: true });
    if (result) saved();
  }

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3 sm:p-4">
        <label className="block space-y-1 text-sm">
          <span>Name</span>
          <input name="name" autoFocus required maxLength={160} defaultValue={contact?.name} className={inputClass} />
        </label>
        <label className="block space-y-1 text-sm">
          <span>Phone number</span>
          <input name="phone" type="tel" required maxLength={40} defaultValue={contact?.phone ?? ""} className={inputClass} />
        </label>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      </div>
      <div className="flex shrink-0 justify-end gap-2 border-t border-border p-3 sm:px-4">
        <button type="button" disabled={pending} className="btn-secondary" onClick={cancel}>Cancel</button>
        <button type="submit" disabled={pending} className="btn-primary">{pending ? "Saving…" : "Save contact"}</button>
      </div>
    </form>
  );
}
