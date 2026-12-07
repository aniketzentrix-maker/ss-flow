"use client";

import Link from "next/link";
import { AlertCallout } from "@/components/alert-callout";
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
    <AlertCallout className="mb-4">
      <p className="text-sm font-semibold">Incomplete lead draft{drafts.length > 1 ? "s" : ""}</p>
      <p className="mt-1 text-xs font-normal opacity-90">
        You have {drafts.length} unfinished lead{drafts.length > 1 ? "s" : ""}. Resume to continue
        where you left off — reminders escalate to your senior after two unanswered alerts.
      </p>
      <ul className="mt-3 space-y-2">
        {drafts.slice(0, 5).map((draft) => (
          <li
            key={draft.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-card/70 px-3 py-2 text-sm"
          >
            <div>
              <p className="font-medium">
                {draft.leadNumber}
                <span className="ml-2 text-xs font-normal text-muted">Draft</span>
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
                Resume draft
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
    </AlertCallout>
  );
}

export function LeadDiscardedDraftList({ drafts }: { drafts: LeadDiscardedDraftSummary[] }) {
  if (!drafts.length) {
    return (
      <section className="rounded-xl border border-border bg-card p-8 text-center">
        <p className="text-sm font-semibold">No discarded leads</p>
        <p className="mt-1 text-xs text-muted">Discarded drafts will appear here for audit.</p>
      </section>
    );
  }
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <p className="text-sm font-semibold">Discarded leads</p>
      <p className="mt-1 text-xs text-muted">These records stay available for audit and are not resumable.</p>
      <div className="mt-3 space-y-2">
        {drafts.map((draft) => (
          <div
            key={draft.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/10 px-3 py-2 text-sm"
          >
            <div>
              <p className="font-medium">
                {draft.leadNumber}
                <span className="ml-2 text-xs font-normal text-danger">Discarded</span>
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
