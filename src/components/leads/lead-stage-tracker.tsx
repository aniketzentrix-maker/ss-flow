import { Check, Circle, X } from "lucide-react";
import { when } from "@/lib/format";
import { leadStatusLabel } from "@/modules/leads/status";

type StageChange = { to: string; date?: Date; user?: string };

export function LeadStageTracker({
  status,
  history,
}: {
  status: string;
  history: StageChange[];
}) {
  // The detail query returns the latest transition first.
  const recent = history.filter((change, index) => change.to !== history[index - 1]?.to);
  if (recent[0]?.to !== status) recent.unshift({ to: status });
  const steps = recent.slice(0, 3).reverse();

  return (
    <section aria-label="Lead progress" className="rounded-xl border border-border bg-card px-4 py-3 shadow-sm">
      <h2 className="mb-2 text-xs font-semibold text-muted">Lead progress</h2>
      <ol className="flex flex-col gap-2 sm:flex-row sm:gap-0">
        {steps.map((step, index) => {
          const current = index === steps.length - 1;
          const stopped = step.to === "LOST" || step.to === "REJECTED";
          const completed = !current || step.to === "CONVERTED";
          const Icon = stopped ? X : completed ? Check : Circle;
          const color = stopped ? "bg-danger" : completed ? "bg-success" : "bg-info";
          return (
            <li key={index} aria-current={current ? "step" : undefined} className="flex min-w-0 items-start sm:flex-1">
              <span className={`relative mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-white ${color}`}>
                {current && !stopped && !completed ? (
                  <span aria-hidden="true" className="absolute inset-0 rounded-full bg-info/40 motion-safe:animate-[ping_1.4s_ease-out_2]" />
                ) : null}
                <Icon aria-hidden="true" size={12} strokeWidth={3} className={Icon === Circle ? "size-2 fill-current" : undefined} />
              </span>
              <div className="min-w-0 pl-2">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-sm font-semibold">{leadStatusLabel(step.to)}</span>
                  {current ? <span className="text-xs font-medium text-muted">Current</span> : null}
                </div>
                {step.date ? <p className="break-words text-xs text-muted">{when(step.date)}{step.user ? ` · ${step.user}` : ""}</p> : null}
              </div>
              {!current ? <span aria-hidden="true" className="mx-3 mt-3 hidden h-px min-w-3 flex-1 bg-border sm:block" /> : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
