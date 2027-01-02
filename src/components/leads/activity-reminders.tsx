"use client";

import Link from "next/link";
import { AlarmClock, ArrowUpRight, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useId, useState } from "react";
import type { loadLeadQueue } from "@/modules/leads/work-queue";
import { queueLabels } from "./queue-labels";

type ReminderData = Awaited<ReturnType<typeof loadLeadQueue>>;

export function ActivityReminders() {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<ReminderData | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [dismissed, setDismissed] = useState("");
  const pathname = usePathname();
  const panelId = useId();
  const counts = data?.counts;
  const total = counts ? counts.call + counts.meeting + counts.task + counts["follow-up"] : 0;
  const signature = data && total ? JSON.stringify([data.counts, data.items.map(row => [row.kind, row.id])]) : "";
  const showAlert = !open && !!signature && dismissed !== signature;

  useEffect(() => {
    const controller = new AbortController();
    let fetching = false;

    async function refresh() {
      if (document.hidden || fetching) return;
      fetching = true;
      try {
        const response = await fetch("/api/v1/leads/activity-reminders", {
          signal: controller.signal, cache: "no-store",
        });
        if (!response.ok) throw new Error("Unable to load reminders");
        const result = await response.json() as { data: ReminderData };
        if (!controller.signal.aborted) {
          setData(result.data);
          setUnavailable(false);
        }
      } catch {
        if (!controller.signal.aborted) setUnavailable(true);
      } finally {
        fetching = false;
      }
    }

    const interval = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("ss-flow:activities-changed", refresh);
    void refresh();
    return () => {
      controller.abort();
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("ss-flow:activities-changed", refresh);
    };
  }, [pathname, open]);

  return (
    <div className="flex h-full shrink-0"
      onKeyDown={event => {
        if (event.key === "Escape" && open) {
          setOpen(false);
          document.getElementById(panelId + "-toggle")?.focus();
        }
      }}>
      <div className="flex h-full items-stretch">
        <span className="sr-only" role="status">{data ? `${total} activity reminders` : ""}</span>
        {open && (
          <section id={panelId} aria-label="Activity reminders" className="absolute bottom-full right-2 mb-2 w-[min(24rem,calc(100vw-1rem))] overflow-hidden rounded-xl border border-border bg-card shadow-lg">
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
              <h2 className="font-semibold">Activity reminders</h2>
              <button type="button" className="rounded p-1 text-muted hover:bg-muted/20" aria-label="Close reminders"
                onClick={() => {
                  setOpen(false);
                  document.getElementById(panelId + "-toggle")?.focus();
                }}><X size={17} /></button>
            </div>
            {unavailable && <p className="px-4 py-2 text-sm text-muted">Reminders are temporarily unavailable.</p>}
            {!data && !unavailable && <p className="px-4 py-3 text-sm text-muted">Loading reminders…</p>}
            {data && total === 0 && <p className="px-4 py-3 text-sm text-muted">No activity reminders.</p>}
            {!!total && <ul className="max-h-[min(45dvh,22rem)] divide-y divide-border overflow-y-auto">
              {data?.items.map(row => (
                <li key={row.kind + row.id}>
                  <Link href={row.href} prefetch={false} onClick={() => setOpen(false)} className="block px-4 py-2.5 hover:bg-muted/15">
                    <span className="block truncate text-sm font-medium">{row.title}</span>
                    <span className={row.overdue ? "text-xs text-danger" : "text-xs text-muted"}>
                      {queueLabels[row.kind]} · {row.time}{row.lead ? " · " + row.lead : ""}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>}
            <Link href="/leads/work-queue" onClick={() => setOpen(false)} className="flex items-center justify-between gap-2 border-t border-border px-4 py-3 text-sm font-medium text-accent">
              Open My Follow-ups <ArrowUpRight size={15} />
            </Link>
          </section>
        )}
        {showAlert && counts && (
          <div className="absolute bottom-full right-2 mb-2 flex w-max max-w-[min(24rem,calc(100vw-1rem))] items-start gap-3 rounded-xl border border-border border-l-4 border-l-amber-500 bg-card p-3 text-sm shadow-lg">
            <button type="button" className="text-left" onClick={() => { setDismissed(signature); setOpen(true); }}>
              <span className="block font-semibold">Activity reminders</span>
              <span className="text-xs text-muted">
                {[
                  counts.call ? `${counts.call} ${counts.call === 1 ? "call" : "calls"} today` : "",
                  counts.meeting ? `${counts.meeting} ${counts.meeting === 1 ? "meeting" : "meetings"} today` : "",
                  counts.task ? `${counts.task} overdue ${counts.task === 1 ? "task" : "tasks"}` : "",
                  counts["follow-up"] ? `${counts["follow-up"]} ${counts["follow-up"] === 1 ? "follow-up" : "follow-ups"} due` : "",
                ].filter(Boolean).join(" · ")}
              </span>
            </button>
            <button type="button" aria-label="Dismiss reminder alert" className="rounded p-1 text-muted hover:bg-muted/20"
              onClick={() => setDismissed(signature)}><X size={15} /></button>
          </div>
        )}
        <button id={panelId + "-toggle"} type="button" aria-expanded={open} aria-controls={open ? panelId : undefined}
          aria-label={total ? "Activity reminders (" + total + ")" : "Activity reminders"} title="Activity reminders"
          className="relative grid h-full w-8 place-items-center border-s border-border text-muted hover:bg-muted/20 hover:text-accent aria-expanded:bg-accent/10 aria-expanded:text-accent sm:w-10"
          onClick={() => { if (!open) setDismissed(signature); setOpen(value => !value); }}>
          <AlarmClock size={17} aria-hidden />
          {!!total && <span className="absolute right-0.5 top-0.5 rounded-full bg-amber-100 px-1 text-[9px] font-bold leading-3 text-amber-950 tabular-nums">{total > 99 ? "99+" : total}</span>}
        </button>
      </div>
    </div>
  );
}
