"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { KanbanView, ListView, StatusBadge, ViewSwitcher, type Query, type Transition } from "@/components/erp";
import { ListingPagination } from "@/components/listing-pagination";
import { controlClass } from "@/components/form-controls";
import { leadSourceLabel, leadStatusLabel, leadStatusTone, LEAD_STATUS_FLOW_ORDER } from "@/modules/leads/status";
import { lostReasonOptions } from "@/modules/leads/lost-reason";
import type { LeadStaleLevel } from "@/modules/leads/follow-up";
import { LeadStaleBadge } from "./lead-follow-up-badges";
import { LeadRowActions } from "./lead-row-actions";
import { saveStage } from "./pipeline";

export type LeadCard = {
  id: string; number: string; customer: string; company: string; phone: string; status: string;
  source: string; products: number; creator: string; assigned: string; recipients: string;
  created: string; required: string; promised: string; followUp: string; overdue: boolean;
  stale: LeadStaleLevel; manage: boolean; targets: string[];
};

const key = (r: LeadCard) => r.id;
const href = (r: LeadCard) => "/leads/" + r.id;
const badge = (r: LeadCard) => <span className="inline-flex flex-wrap gap-1">
  <StatusBadge label={leadStatusLabel(r.status)} tone={leadStatusTone(r.status)} />
  <LeadStaleBadge level={r.stale} />
</span>;
const followUp = (r: LeadCard) => <span className={r.overdue ? "font-semibold text-danger" : ""}>{r.followUp}</span>;
const actions = (r: LeadCard) => <LeadRowActions id={r.id} canDelete={r.manage} />;

export function LeadWorkspace({ query, toolbar, beforeRows, rows, pagination }: {
  query: Query; toolbar: ReactNode; beforeRows: ReactNode; rows: LeadCard[];
  pagination: { page: number; pageSize: number; total: number };
}) {
  const router = useRouter();
  const board = query.view === "kanban";
  const pages = { ...pagination, sizes: [10, 20, 50] };
  const header = <>{toolbar}
    <ViewSwitcher current={board ? "kanban" : "list"} views={[{ id: "list", label: "List" }, { id: "kanban", label: "Kanban" }]}
      onChange={view => {
        const params = new URLSearchParams(window.location.search);
        params.set("view", view);
        router.push("/leads?" + params, { scroll: false });
      }} />
  </>;
  if (board) return <>
    <Pipeline rows={rows} toolbar={header} beforeRows={beforeRows} />
    <ListingPagination {...pages} path="/leads" filters={query} noun="leads" />
  </>;
  return <ListView<LeadCard> title="Leads" toolbar={header} beforeRows={beforeRows} search={false}
    path="/leads" query={query} pagination={pages} selectable rows={rows} getRowKey={key} getRowHref={href}
    columns={[
      { id: "number", label: "Lead #", sortKey: "leadNumber", cell: r => <Link className="text-blue-700" href={href(r)}>{r.number}</Link> },
      { id: "customer", label: "Customer", cell: r => r.customer },
      { id: "company", label: "Company name", cell: r => r.company, group: r => r.company },
      { id: "phone", label: "Phone", cell: r => r.phone },
      { id: "status", label: "Status", cell: badge, group: r => leadStatusLabel(r.status) },
      { id: "source", label: "Source", cell: r => leadSourceLabel(r.source), group: r => leadSourceLabel(r.source) },
      { id: "creator", label: "Created by", group: r => r.creator, cell: r => <>{r.creator}
        {r.recipients && <p className="text-xs text-muted">Transferred to {r.recipients}</p>}</> },
      { id: "assigned", label: "Assigned to", cell: r => r.assigned, group: r => r.assigned },
      { id: "follow", label: "Next follow-up", sortKey: "nextFollowUpAt", cell: followUp },
      { id: "created", label: "Created", sortKey: "createdAt", cell: r => r.created, group: r => r.created },
      { id: "required", label: "Required", sortKey: "requiredDeliveryDate", cell: r => r.required },
      { id: "promised", label: "Promised", sortKey: "promisedDeliveryDate", cell: r => r.promised },
      { id: "actions", label: "Actions", cell: actions, stopRowClick: true },
    ]} />;
}

function Pipeline({ rows, toolbar, beforeRows }: { rows: LeadCard[]; toolbar: ReactNode; beforeRows: ReactNode }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [request, setRequest] = useState<{ row: LeadCard; target: string; resolve: (fields: FormData | null) => void }>();
  const [other, setOther] = useState(false);
  const transition: Transition<LeadCard> = {
    canMove: (row, target) => row.targets.includes(target),
    validate: (row, target) => row.targets.includes(target) && row.manage
      ? { ok: true } : { ok: false, message: "Open the lead to check available actions." },
    mutate: async (row, target) => {
      const fields = await new Promise<FormData | null>(resolve => {
        setOther(false);
        setRequest({ row, target, resolve });
        dialog.current!.showModal();
      });
      if (!fields) return { ok: true };
      const result = await saveStage(row.id, target, fields);
      if (result.ok) router.refresh();
      return result;
    },
  };
  const stages = LEAD_STATUS_FLOW_ORDER.filter(id => !["DRAFT", "DISCARDED", "VERIFICATION_PENDING"].includes(id)
    || rows.some(row => row.status === id));
  return <>
    <KanbanView title="Lead pipeline" rows={rows} toolbar={toolbar} beforeRows={<>{beforeRows}
      <p className="text-xs text-muted">Showing this page only. Move to Contacted to schedule a follow-up, or Lost to record a reason. Open the lead for verification, quotation and conversion.</p></>}
      getRowKey={key} stage={r => r.status} transition={transition}
      columns={stages.map(id => ({ id, label: leadStatusLabel(id) }))}
      card={r => ({
        title: r.number, status: badge(r),
        subtitle: <Link className="font-semibold text-blue-700 hover:underline" href={href(r)}>{r.customer} · {r.company}</Link>,
        fields: <>
          <p>{r.assigned} · {r.products} products</p>
          <p>Follow-up {followUp(r)}</p>
          <div className="flex items-center justify-between"><a href={"tel:" + r.phone}>{r.phone}</a>{actions(r)}</div>
        </>,
      })} />
    <dialog ref={dialog} aria-label="Update lead stage" className="fixed inset-0 m-auto w-[min(92vw,420px)] rounded-lg p-5 backdrop:bg-black/30"
      onClose={() => { request?.resolve(null); setRequest(undefined); }}>
      {request && <form className="grid gap-3 text-sm" onSubmit={e => {
        e.preventDefault();
        request.resolve(new FormData(e.currentTarget));
        dialog.current?.close();
      }}>
        <h2 className="font-semibold">{request.row.number} · {leadStatusLabel(request.target)}</h2>
        {request.target === "CONTACTED" ?
          <label>Next follow-up<input className={controlClass} required type="datetime-local" name="nextFollowUpAt" /></label> :
          <label>Reason for loss<select required className={controlClass} name="lostReasonCode" defaultValue="" onChange={e => setOther(e.target.value === "OTHER")}>
            <option value="">Select a reason</option>
            {lostReasonOptions("LOST").map(o => <option key={o.code} value={o.code}>{o.label}</option>)}
          </select></label>}
        <label>Note<textarea required={other} maxLength={500} className={controlClass} name="lostReasonNote" /></label>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={() => dialog.current?.close()}>Cancel</button>
          <button className="btn-primary">{request.target === "CONTACTED" ? "Save follow-up" : "Mark as lost"}</button>
        </div>
      </form>}
    </dialog>
  </>;
}
