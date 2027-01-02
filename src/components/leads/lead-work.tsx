"use client";

import { CalendarDays, Check, ListChecks, Phone, StickyNote, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { usePost } from "@/components/use-post";
import { toast } from "@/components/toast";
import type { listLeadWork } from "@/modules/leads/work";
import { callOutcomes } from "@/modules/leads/call-outcomes";

const options = [
  { kind: "note", label: "Add note", icon: StickyNote },
  { kind: "task", label: "Create task", icon: ListChecks },
  { kind: "call", label: "Schedule call", icon: Phone },
  { kind: "meeting", label: "Schedule meeting", icon: CalendarDays },
] as const;
type Kind = typeof options[number]["kind"];
const field = "mt-1 block w-full min-w-0 rounded-md border border-border bg-card px-3 py-2";
type WorkItem = Awaited<ReturnType<typeof listLeadWork>>[number];

function istInput(value?: string | null) {
  if (!value) return "";
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(new Date(value)).replace(" ", "T");
}

export function LeadWork({ leadId, items, canManage, canSchedule, open, taskAssignees, clientEmail }: {
  leadId: string;
  items: Awaited<ReturnType<typeof listLeadWork>>;
  canManage: boolean;
  canSchedule: boolean;
  open: boolean;
  taskAssignees: { id: string; name: string; code: string }[];
  clientEmail?: string | null;
}) {
  const [kind, setKind] = useState<Kind | null>(null);
  const formId = useId();
  const cardRef = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [sendInvite, setSendInvite] = useState(false);
  const [online, setOnline] = useState(false);
  const [editing, setEditing] = useState<{ id: string; action: "reschedule" | "outcome" | "cancel" } | null>(null);
  const editedItem = editing ? items.find(item => item.id === editing.id) : undefined;
  const { post, pending, error } = usePost();
  const router = useRouter();
  const invitePending = items.some(item => item.type === "meeting" && ["pending", "sending"].includes(item.inviteStatus ?? ""));
  useEffect(() => {
    if (!invitePending) return;
    let checks = 0;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      router.refresh();
      if (++checks === 3) window.clearInterval(timer);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [invitePending, router]);
  useEffect(() => {
    if (kind || editing) cardRef.current?.querySelector<HTMLElement>("form input, form textarea, form select, form button")?.focus({ preventScroll: true });
  }, [kind, editing]);

  function closeForm() {
    setKind(null);
    setEditing(null);
    trigger.current?.focus({ preventScroll: true });
  }

  const url = "/api/v1/leads/" + leadId;
  if (!canManage && !items.length) return null;
  const note = kind === "note";
  const cardTitle = kind ? options.find(item => item.kind === kind)?.label
    : editing?.action === "cancel" ? "Cancel meeting" : editing?.action === "outcome" ? "Log outcome" : "Reschedule activity";
  return (
    <>
      {canManage && (
        <div role="group" aria-label="Lead activity actions" data-lead-activity-bar=""
          className="fixed right-0 top-1/2 z-20 flex w-9 -translate-y-1/2 flex-col divide-y divide-border rounded-l-lg border border-r-0 border-border bg-card text-accent shadow-sm">
        {options.filter(item => item.kind === "note" || (canSchedule && open)).map(item => (
          <button key={item.kind} type="button" disabled={pending} aria-label={item.label}
            aria-expanded={kind === item.kind} aria-controls={kind === item.kind ? formId : undefined}
            className="group relative grid h-9 w-full place-items-center transition-colors first:rounded-tl-lg last:rounded-bl-lg hover:bg-accent/10 focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent disabled:opacity-50 aria-expanded:bg-accent/10"
            onClick={event => {
              trigger.current = event.currentTarget;
              setEditing(null);
              setSendInvite(false);
              setOnline(false);
              setKind(kind === item.kind ? null : item.kind);
            }}>
            <item.icon size={17} aria-hidden />
            <span aria-hidden className="pointer-events-none absolute right-full top-1/2 mr-2 -translate-y-1/2 translate-x-1 whitespace-nowrap rounded-md bg-ink px-2.5 py-1.5 text-xs font-medium text-white opacity-0 shadow-sm transition duration-150 group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100 motion-reduce:transition-none">
              {item.label}
            </span>
          </button>
        ))}
        </div>
      )}
      {(kind || (editing && editedItem)) && <div ref={cardRef} id={formId} role="region" aria-labelledby={formId + "-title"}
        className="fixed right-11 top-1/2 z-20 max-h-[min(70dvh,38rem)] w-[min(22rem,calc(100vw-3.25rem))] -translate-y-1/2 overflow-y-auto overscroll-contain rounded-xl border border-border bg-card p-3 text-sm shadow-lg sm:p-4"
        onKeyDown={event => {
          if (event.key === "Escape" && !pending) {
            event.preventDefault();
            closeForm();
          }
        }}>
        <div className="mb-3 flex items-center justify-between gap-2 border-b border-border pb-2">
          <h2 id={formId + "-title"} className="font-semibold">{cardTitle}</h2>
          <button type="button" aria-label="Close activity form" disabled={pending} onClick={closeForm}
            className="grid size-8 shrink-0 place-items-center rounded text-muted hover:bg-muted/20 disabled:opacity-50">
            <X size={16} aria-hidden />
          </button>
        </div>
      {kind && <form key={kind} aria-label={cardTitle} className="grid gap-3"
        onSubmit={async event => {
        event.preventDefault();
          if (pending) return;
        const form = new FormData(event.currentTarget);
        const value = (key: string) => String(form.get(key) ?? "").trim();
        const time = (key: string) => value(key) ? value(key) + ":00+05:30" : undefined;
        const subject = value("subject");
        const input = note
          ? { activityType: "note", description: subject, nextFollowUpAt: time("followUp") }
          : { kind, subject, date: value("date"), startsAt: time("start"), endsAt: time("end"), location: value("location"),
            employeeId: value("employeeId") || undefined, online: value("online") === "on",
            inviteEmail: sendInvite && kind === "meeting" ? value("inviteEmail") : undefined };
        const result = await post(url + (note ? "/activity" : "/work"), input, { silent: true });
        if (result) {
          closeForm();
          toast.success(note ? "Note added to timeline." : value("employeeId") ? "Task assigned and employee notified."
            : kind === "meeting" && sendInvite ? "Meeting saved. Calendar invite queued." : "Activity saved.");
        }
      }}>
        {note ? (
          <label>Note
            <textarea className={field} name="subject" placeholder="What did you discuss with this customer?" rows={3} required minLength={3} maxLength={2000} />
          </label>
        ) : (
          <label>Subject
            <input className={field} name="subject" required minLength={2} maxLength={200} />
          </label>
        )}
        {note && open && <label>Next follow-up (optional, IST)
          <input type="datetime-local" name="followUp" className={field} />
        </label>}
        {kind === "task" && <>
          <label>Due date<input type="date" name="date" required className={field} /></label>
          <label>Assign to
            <select name="employeeId" className={field} defaultValue="">
              <option value="">Me</option>
              {taskAssignees.map(employee => <option key={employee.id} value={employee.id}>{employee.name} ({employee.code})</option>)}
            </select>
          </label>
        </>}
        {(kind === "call" || kind === "meeting") && <label>Starts (IST)
          <input type="datetime-local" name="start" required className={field} />
        </label>}
        {kind === "meeting" && <>
          <label>Ends (IST)<input type="datetime-local" name="end" required className={field} /></label>
          <label>Client location<input name="location" maxLength={250} className={field} /></label>
          <div className="space-y-2">
            <label className="flex items-center gap-2">
              <input type="checkbox" name="online" checked={online} onChange={event => setOnline(event.target.checked)} />Online meeting
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={sendInvite} onChange={event => setSendInvite(event.target.checked)} />
              Send calendar invite
            </label>
            {sendInvite && <label className="block max-w-md">Invite email
              <input type="email" name="inviteEmail" defaultValue={clientEmail ?? ""} required maxLength={254} className={field} />
            </label>}
            {online && <p className="text-xs text-muted">Enable the calendar invite to queue a Google Meet link once Google Calendar is configured.</p>}
          </div>
        </>}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {!note && kind !== "task" && <span className="mr-auto text-xs text-muted">Assigned to you</span>}
          <button type="button" className="btn-secondary" disabled={pending} onClick={closeForm}>Cancel</button>
          <button className="btn-primary" disabled={pending}>{pending ? "Saving…" : options.find(o => o.kind === kind)?.label}</button>
        </div>
      </form>}
      {error && <p role="alert" className="mt-2 text-danger">{error}</p>}
      {editing && editedItem && (
        <EditActivity key={editedItem.id + editing.action} item={editedItem} action={editing.action} pending={pending}
          close={closeForm} submit={async body => {
            const saved = await post(url + "/work", body, { silent: true });
            if (saved) {
              closeForm();
              toast.success(editing.action === "cancel" ? "Meeting cancelled."
                : editing.action === "outcome" ? "Call outcome logged." : "Activity rescheduled.");
            }
          }} />
      )}
      </div>}
      {items.length > 0 && <section aria-label="Lead activities" className="rounded-xl border border-border bg-card p-4 text-sm">
      <h2 className="font-semibold">Open activities ({items.length})</h2>
      {!kind && !editing && error && <p role="alert" className="mt-2 text-danger">{error}</p>}
      {items.map(item => (
        <div key={item.id} className="mt-3 border-t border-border pt-3">
        <div className="flex flex-wrap items-center gap-3">
          <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-medium capitalize">{item.type}</span>
          <div className="mr-auto min-w-0">
            <p className="font-medium">{item.subject}</p>
            <p className="text-xs text-muted">{item.date} · {item.owner}</p>
            {item.type === "meeting" && item.inviteStatus && (
              <p className="text-xs text-muted">
                {item.inviteStatus === "sent" ? "Invite sent" : item.inviteStatus === "failed" ? "Invite delivery failed" : "Invite pending"}
              </p>
            )}
          </div>
          {item.type === "meeting" && item.meetingUrl?.startsWith("https://meet.google.com/") &&
            <a className="text-accent" href={item.meetingUrl} target="_blank" rel="noreferrer">Join meeting</a>}
          {canManage && canSchedule && item.canEdit && (
            <div className="flex flex-wrap items-center gap-2">
              {(["reschedule", ...(item.type === "meeting" ? ["cancel"] : item.type === "call" ? ["outcome"] : [])] as const).map(action => (
                <button key={action} type="button" disabled={pending} className="btn-secondary"
                  onClick={event => {
                    trigger.current = event.currentTarget;
                    setKind(null);
                    setEditing({ id: item.id, action: action as "reschedule" | "outcome" | "cancel" });
                  }}>
                  {action === "reschedule" ? "Reschedule" : action === "cancel" ? "Cancel meeting" : "Log outcome"}
                </button>
              ))}
            </div>
          )}
          {canManage && canSchedule && item.mine && item.type === "task" && (
            <button disabled={pending} className="inline-flex items-center gap-1 text-accent" onClick={async () => {
              const done = await post(url + "/work", { kind: "complete", type: item.type, id: item.id }, { silent: true });
              if (done) toast.success("Activity completed.");
            }}><Check size={15} /> Mark complete</button>
          )}
        </div>
        </div>
      ))}
      </section>}
    </>
  );
}

function EditActivity({ item, action, pending, close, submit }: {
  item: WorkItem;
  action: "reschedule" | "outcome" | "cancel";
  pending: boolean;
  close: () => void;
  submit: (body: Record<string, string | undefined>) => Promise<void>;
}) {
  return (
    <form className="grid gap-3"
      onSubmit={event => {
        event.preventDefault();
        if (pending) return;
        const form = new FormData(event.currentTarget);
        const value = (key: string) => String(form.get(key) ?? "").trim();
        const time = (key: string) => value(key) ? value(key) + ":00+05:30" : undefined;
        void submit({ id: item.id, kind: action === "cancel" ? "cancel-meeting" : action === "outcome" ? "call-outcome" : "reschedule-" + item.type,
          date: value("date"), startsAt: time("start"), endsAt: time("end"), location: value("location"),
          outcome: value("outcome"), notes: value("notes") });
      }}>
      {action === "cancel" && <p className="text-sm">Cancel this meeting? A cancellation will be queued if an invite email was set.</p>}
      {action === "outcome" && <>
        <label>Outcome<select name="outcome" required className={field} defaultValue="">
          <option value="" disabled>Choose outcome</option>
          {callOutcomes.map(value => <option key={value}>{value}</option>)}
        </select></label>
        <label>Notes<textarea name="notes" rows={2} maxLength={2000} className={field} /></label>
      </>}
      {action === "reschedule" && (item.type === "task"
        ? <label>Due date<input type="date" name="date" defaultValue={item.startsAt?.slice(0, 10)} required className={field} /></label>
        : <>
          <label>Starts (IST)<input type="datetime-local" name="start" defaultValue={istInput(item.startsAt)} required className={field} /></label>
          {item.type === "meeting" && <>
            <label>Ends (IST)<input type="datetime-local" name="end" defaultValue={istInput(item.endsAt)} required className={field} /></label>
            <label>Location<input name="location" maxLength={250} defaultValue={item.location ?? ""} className={field} /></label>
          </>}
        </>)}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" disabled={pending} onClick={close}>Back</button>
        <button className="btn-primary" disabled={pending}>{pending ? "Saving…" : action === "cancel" ? "Confirm cancellation" : "Save"}</button>
      </div>
    </form>
  );
}
