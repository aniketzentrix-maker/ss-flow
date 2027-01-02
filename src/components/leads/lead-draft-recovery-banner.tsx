"use client";

import Link from "next/link";
import { ChevronDown, FileClock } from "lucide-react";
import { Button } from "@/components/ui";
import { when } from "@/lib/format";

export type LeadDraftSummary = {
  id: string;
  leadNumber: string;
  customerName: string;
  companyName: string | null;
  draftAutosavedAt: string | null;
  draftReminderCount: number;
  createdAt: string;
};

export type LeadDiscardedDraftSummary = {
  id: string;
  leadNumber: string;
  customerName: string;
  companyName: string | null;
  discardedAt: string;
  discardedBy: string;
};

export function LeadDraftRecoveryBanner({
  drafts,
  onDiscard,
}: {
  drafts: LeadDraftSummary[];
  onDiscard?: (id: string) => void;
}) {
  if (!drafts.length) return null;

  return (
    <details className="group/drafts rounded-xl border border-border bg-card">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium hover:bg-slate-50 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        <FileClock size={16} className="text-muted" aria-hidden />
        My drafts
        <span className="rounded-full bg-blue-50 px-2 py-0.5 text-xs font-semibold tabular-nums text-blue-700">{drafts.length}</span>
        <ChevronDown size={16} className="ml-auto text-muted transition-transform group-open/drafts:rotate-180" aria-hidden />
      </summary>
      <ul className="max-h-[min(32dvh,18rem)] divide-y divide-border overflow-y-auto border-t border-border px-4">
        {drafts.map((draft) => (
          <li
            key={draft.id}
            className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
          >
            <div>
              <p className="font-medium">
                {draft.leadNumber}
              </p>
              <p className="text-xs text-muted">
                {draft.companyName || draft.customerName || "Untitled"}
                {draft.draftAutosavedAt
                  ? ` · saved ${when(draft.draftAutosavedAt)}`
                  : null}
                {draft.draftReminderCount
                  ? ` · reminders: ${draft.draftReminderCount}`
                  : null}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Link
                href={`/leads/new?draftId=${encodeURIComponent(draft.id)}`}
                prefetch={false}
                className="btn-primary inline-flex h-9 items-center rounded-[10px] px-3 text-sm font-semibold text-white"
              >
                Resume
              </Link>
              {onDiscard ? (
                <Button type="button" tone="ghost" className="h-9 px-3 text-sm" onClick={() => onDiscard(draft.id)}>
                  Discard
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function LeadDiscardedDraftList({ drafts }: { drafts: LeadDiscardedDraftSummary[] }) {
  if (!drafts.length) {
    return (
      <section className="rounded-xl border border-border bg-card p-8 text-center">
        <p className="text-sm font-semibold">No discarded leads</p>
      </section>
    );
  }
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div className="space-y-2">
        {drafts.map((draft) => (
          <div
            key={draft.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/10 px-3 py-2 text-sm"
          >
            <div>
              <p className="font-medium">
                {draft.leadNumber}
              </p>
              <p className="text-xs text-muted">
                {draft.companyName || draft.customerName || "Untitled"}
              </p>
            </div>
            <p className="text-xs text-muted">
              By {draft.discardedBy} · {when(draft.discardedAt)}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}
