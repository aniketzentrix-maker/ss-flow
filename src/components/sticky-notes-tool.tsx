"use client";

import { ChevronLeft, ChevronRight, Pencil, Plus, StickyNote, Trash2, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { usePost } from "@/components/use-post";
import { toast } from "@/components/toast";
import { when } from "@/lib/format";
import type { listStickyNotes } from "@/modules/sticky-notes/service";

type NotesPage = Awaited<ReturnType<typeof listStickyNotes>>;
type Note = NotesPage["notes"][number];
const endpoint = "/api/v1/sticky-notes";
const control = "w-full rounded-md border border-border bg-card p-2 text-sm";

export function StickyNotesTool() {
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<Note | "new" | null>(null);
  const [deleting, setDeleting] = useState<Note | null>(null);
  const [data, setData] = useState<NotesPage | null>(null);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(`${endpoint}?page=${page}`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error();
        const result = await response.json() as { data: NotesPage };
        if (!controller.signal.aborted) {
          setData(result.data);
          setError("");
        }
      } catch {
        if (!controller.signal.aborted) setError("Could not load your notes.");
      }
    })();
    return () => controller.abort();
  }, [open, page, revision]);

  function close() {
    setOpen(false);
    setTarget(null);
    setDeleting(null);
    setData(null);
    setError("");
    setPage(1);
    trigger.current?.focus({ preventScroll: true });
  }

  function saved() {
    setTarget(null);
    setDeleting(null);
    setPage(1);
    setData(null);
    setRevision(value => value + 1);
  }

  return (
    <div className="flex h-full shrink-0" onKeyDown={event => {
      if (open && event.key === "Escape") close();
    }}>
      <button ref={trigger} type="button" aria-label="Sticky Notes" title="Sticky Notes"
        aria-expanded={open} aria-controls={open ? panelId : undefined}
        className="grid h-full w-8 place-items-center border-s border-border text-muted hover:bg-muted/20 hover:text-accent aria-expanded:bg-accent/10 aria-expanded:text-accent sm:w-10"
        onClick={() => open ? close() : setOpen(true)}>
        <StickyNote size={17} aria-hidden />
      </button>
      {open && (
        <section id={panelId} aria-label="Sticky Notes" className="absolute bottom-full right-2 z-20 mb-2 w-[min(24rem,calc(100vw-1rem))] overflow-hidden rounded-xl border border-border bg-card shadow-lg">
          <header className="flex items-center gap-2 border-b border-border px-3 py-2">
            <h2 className="mr-auto font-semibold">Sticky Notes</h2>
            {!target && !deleting && <button type="button" className="btn-primary" onClick={() => setTarget("new")}><Plus size={15} aria-hidden /> New note</button>}
            <button type="button" aria-label="Close sticky notes" className="grid size-8 place-items-center rounded hover:bg-muted/20" onClick={close}><X size={16} aria-hidden /></button>
          </header>
          <div className="max-h-[55dvh] overflow-y-auto overscroll-contain">
            {deleting ? (
              <DeleteNote note={deleting} back={() => setDeleting(null)} saved={saved} />
            ) : target ? (
              <NoteEditor key={target === "new" ? "new" : target.id} note={target === "new" ? undefined : target}
                back={() => setTarget(null)} saved={saved} remove={setDeleting} />
            ) : error ? (
              <div className="flex items-center justify-between gap-2 p-3 text-sm">
                <p role="alert" className="text-danger">{error}</p>
                <button type="button" className="btn-secondary" onClick={() => setRevision(value => value + 1)}>Retry</button>
              </div>
            ) : !data ? (
              <p className="p-3 text-sm text-muted">Loading your notes…</p>
            ) : !data.notes.length ? (
              <p className="p-3 text-sm text-muted">No saved notes yet.</p>
            ) : (
              <ul className="divide-y divide-border">
                {data.notes.map(note => (
                  <li key={note.id} className="flex flex-wrap items-center gap-x-2 pr-3">
                    <button type="button" onClick={() => setTarget(note)}
                      className="min-w-0 flex-1 space-y-1 px-3 py-2.5 text-left hover:bg-amber-50/60">
                      <span className="block truncate text-sm font-semibold">{note.title || "Untitled note"}</span>
                      <span className="block truncate text-sm text-muted">{note.body}</span>
                      <span className="block text-xs text-muted">{when(note.updatedAt)}</span>
                    </button>
                    <div className="ml-auto flex shrink-0 items-center gap-1">
                      <button type="button" aria-label={`Edit ${note.title || "untitled note"}`}
                        className="btn-ghost" onClick={() => setTarget(note)}>
                        <Pencil size={14} aria-hidden /> Edit
                      </button>
                      <button type="button" aria-label={`Delete ${note.title || "untitled note"}`}
                        className="btn text-danger hover:bg-danger/10" onClick={() => setDeleting(note)}>
                        <Trash2 size={14} aria-hidden /> Delete
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {!target && !deleting && data && data.lastPage > 1 && (
            <footer className="flex items-center justify-between border-t border-border px-3 py-2 text-xs text-muted">
              <button type="button" aria-label="Previous notes page" disabled={data.page <= 1} className="btn-secondary"
                onClick={() => { setPage(data.page - 1); setData(null); }}><ChevronLeft size={15} /></button>
              Page {data.page} of {data.lastPage}
              <button type="button" aria-label="Next notes page" disabled={data.page >= data.lastPage} className="btn-secondary"
                onClick={() => { setPage(data.page + 1); setData(null); }}><ChevronRight size={15} /></button>
            </footer>
          )}
        </section>
      )}
    </div>
  );
}

function DeleteNote({ note, back, saved }: { note: Note; back: () => void; saved: () => void }) {
  const { post, pending, error } = usePost();

  return (
    <div className="space-y-3 p-3 text-sm">
      <p>Delete <strong className="break-words">{note.title || "Untitled note"}</strong> permanently?</p>
      {error && <p role="alert" className="text-danger">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" disabled={pending} className="btn-secondary" onClick={back}>Keep note</button>
        <button type="button" disabled={pending} className="btn bg-danger text-white" onClick={async () => {
          const result = await post(endpoint, { action: "delete", id: note.id, version: note.updatedAt }, { silent: true });
          if (result) {
            toast.success("Note deleted.");
            saved();
          }
        }}>{pending ? "Deleting…" : "Delete note"}</button>
      </div>
    </div>
  );
}

function NoteEditor({ note, back, saved, remove }: {
  note?: Note; back: () => void; saved: () => void; remove: (note: Note) => void;
}) {
  const { post, pending, error } = usePost();

  return (
    <form className="grid gap-3 p-3 text-sm" aria-label={note ? "Edit note" : "New note"}
      onSubmit={async event => {
        event.preventDefault();
        if (pending) return;
        const form = new FormData(event.currentTarget);
        const result = await post(endpoint, {
          action: note ? "update" : "create",
          ...(note ? { id: note.id, version: note.updatedAt } : {}),
          title: String(form.get("title") ?? ""),
          body: String(form.get("body") ?? ""),
        }, { silent: true });
        if (result) {
          toast.success("Note saved.");
          saved();
        }
      }}>
      <label className="grid gap-1">Title <input name="title" placeholder="Optional" maxLength={100} defaultValue={note?.title} className={control} /></label>
      <label className="grid gap-1">Note <textarea name="body" required maxLength={5000} rows={6} defaultValue={note?.body} className={control + " bg-amber-50/60"} /></label>
      {error && <p role="alert" className="text-danger">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {note && <button type="button" disabled={pending} className="mr-auto rounded px-2 text-danger hover:bg-danger/10" onClick={() => remove(note)}>Delete</button>}
        <button type="button" disabled={pending} className="btn-secondary" onClick={back}>Cancel</button>
        <button type="submit" disabled={pending} className="btn-primary">{pending ? "Saving…" : "Save note"}</button>
      </div>
    </form>
  );
}
