"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { GripVertical } from "lucide-react";
import { usePost } from "@/components/use-post";
import { statusRequiresNextFollowUp } from "@/modules/leads/follow-up";
import { lostReasonOptions } from "@/modules/leads/lost-reason";
import { LEAD_STATUS_FLOW_ORDER, leadStatusLabel, type LeadStatus } from "@/modules/leads/status";
import { LeadCheckbox, SaveLead } from "./lead-view-tools";

type Card = {
  id: string;
  number: string;
  customer: string;
  company: string | null;
  saved: boolean;
  priority: string;
  owner: string;
  status: string;
  followUp: string;
  overdue: boolean;
  targets: LeadStatus[];
};

type Move = { card: Card; stage: LeadStatus };

function MoveDialog({ card, stage, close }: Move & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState("");
  const { post, pending, error } = usePost();
  const outcome = stage === "LOST" || stage === "REJECTED";
  const control = "w-full rounded-md border border-border bg-card p-2";

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog ref={dialog} aria-labelledby="move-lead" className="m-auto w-[min(94vw,26rem)] rounded-xl bg-card p-5 shadow-lg backdrop:bg-black/40"
      onCancel={event => { if (pending) event.preventDefault(); else close(); }}>
      <form className="grid gap-4 text-sm" onSubmit={async event => {
        event.preventDefault();
        if (pending) return;
        const form = new FormData(event.currentTarget);
        const date = form.get("followUp");
        const note = String(form.get("note")).trim();
        const result = await post(`/api/v1/leads/${card.id}/status`, {
          status: stage,
          nextFollowUpAt: date ? String(date) + "+05:30" : undefined,
          lostReasonCode: reason || undefined,
          lostReasonNote: outcome ? note : undefined,
          reason: note || undefined,
        }, { successMessage: "Lead stage updated." });
        if (result) close();
      }}>
        <div>
          <h2 id="move-lead" className="text-lg font-semibold">Move {card.number}</h2>
          <p className="break-words">{card.customer}</p>
          <p className="mt-2 font-medium">{leadStatusLabel(card.status)} → {leadStatusLabel(stage)}</p>
        </div>
        {statusRequiresNextFollowUp(stage) && (
          <label className="grid gap-1">Next follow-up (IST)
            <input required type="datetime-local" name="followUp" className={control} />
          </label>
        )}
        {outcome && (
          <label className="grid gap-1">Reason
            <select required className={control} value={reason} onChange={event => setReason(event.target.value)}>
              <option value="">Select reason</option>
              {lostReasonOptions(stage).map(item => <option key={item.code} value={item.code}>{item.label}</option>)}
            </select>
          </label>
        )}
        <label className="grid gap-1">{reason === "OTHER" ? "Details (required)" : "Note (optional)"}
          <textarea name="note" className={control} rows={3} maxLength={500} required={reason === "OTHER"} />
        </label>
        {error && <p role="alert" className="text-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={close} disabled={pending}>Cancel</button>
          <button className="btn-primary" disabled={pending}>{pending ? "Saving…" : "Move lead"}</button>
        </div>
      </form>
    </dialog>
  );
}

export function LeadBoard({ cards }: { cards: Card[] }) {
  const [dragged, setDragged] = useState<Card | null>(null);
  const [move, setMove] = useState<Move | null>(null);
  const stages = new Set<string>([...LEAD_STATUS_FLOW_ORDER, ...cards.map(card => card.status)]);
  return (
    <div className="flex min-w-0 gap-3 overflow-x-auto pb-3" aria-label="Lead stages on this page">
      {[...stages].map(stage => {
        const rows = cards.filter(card => card.status === stage);
        if (!rows.length && !cards.some(card => card.targets.some(target => target === stage))) return null;
        const target = dragged?.targets.find(value => value === stage);
        return (
          <section key={stage}
            onDragOver={event => { if (target) event.preventDefault(); }}
            onDrop={event => {
              event.preventDefault();
              if (dragged && target) setMove({ card: dragged, stage: target });
              setDragged(null);
            }}
            className={`w-72 max-w-full shrink-0 space-y-3 rounded-xl border p-3 ${target ? "border-blue-500 bg-blue-50" : "border-border bg-slate-100"}`}>
            <h3 className="flex items-center justify-between text-sm font-semibold">
              {leadStatusLabel(stage)} <span className="rounded-full bg-card px-2">{rows.length}</span>
            </h3>
            {rows.map(card => (
              <article key={card.id} draggable={card.targets.length > 0}
                onDragStart={event => {
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", card.number);
                  setDragged(card);
                }}
                onDragEnd={() => setDragged(null)}
                className="rounded-lg border border-border bg-card p-3 text-sm shadow-sm [&[draggable=true]]:cursor-grab">
                <div className="flex items-center gap-2 text-xs text-muted">
                  <LeadCheckbox id={card.id} number={card.number} />
                  {!["DRAFT", "DISCARDED"].includes(card.status) &&
                    <SaveLead id={card.id} number={card.number} saved={card.saved} />}
                  {card.number}
                  {!!card.targets.length && <GripVertical className="ml-auto" size={16} aria-hidden />}
                </div>
                <Link draggable={false} href={`/leads/${card.id}`} className="mt-2 block break-words font-semibold hover:underline">
                  {card.customer}
                </Link>
                {card.company && card.company !== card.customer && <p className="break-words text-xs text-muted">{card.company}</p>}
                <div className="mt-2 flex items-center justify-between gap-2">
                  <p className="break-words text-muted">{card.owner}</p>
                  <span className={card.priority === "High" ? "text-xs font-medium text-danger" : "text-xs text-muted"}>{card.priority} priority</span>
                </div>
                {card.followUp && <p className={card.overdue ? "mt-2 text-danger" : "mt-2"}>Follow-up {card.followUp}</p>}
                {!!card.targets.length && (
                  <select value="" aria-label={"Move " + card.number} className="mt-3 w-full rounded-md border border-border bg-card p-2 text-xs"
                    onChange={event => {
                      const next = card.targets.find(value => value === event.target.value);
                      if (next) setMove({ card, stage: next });
                    }}>
                    <option value="">Move to…</option>
                    {card.targets.map(value => <option key={value} value={value}>{leadStatusLabel(value)}</option>)}
                  </select>
                )}
              </article>
            ))}
          </section>
        );
      })}
      {move && <MoveDialog {...move} close={() => setMove(null)} />}
    </div>
  );
}
