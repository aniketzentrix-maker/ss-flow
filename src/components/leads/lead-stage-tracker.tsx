import { Check, ChartColumn, Circle, X } from "lucide-react";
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
    <section
      aria-label="Lead progress"
      className="rounded-[14px] border border-[#e5e8ee] bg-white px-3 py-2.5 shadow-sm sm:px-4"
    >
      <h2 className="mb-2 flex items-center gap-1.5 text-[13px] font-bold text-[#10284d]">
        <ChartColumn className="size-3.5 text-[#10284d]" strokeWidth={1.75} aria-hidden />
        Lead Progress
      </h2>

      <ol className="flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-0">
        {steps.map((step, index) => {
          const current = index === steps.length - 1;
          const stopped = step.to === "LOST" || step.to === "REJECTED";
          const completed = !current || step.to === "CONVERTED";
          const label = leadStatusLabel(step.to);

          return (
            <li
              key={`${step.to}-${index}`}
              aria-current={current ? "step" : undefined}
              className="relative flex min-w-0 sm:flex-1 sm:flex-col sm:items-center sm:text-center"
            >
              <div className="flex items-center sm:w-full sm:justify-center">
                {index > 0 ? (
                  <span
                    aria-hidden
                    className="mr-2 hidden h-px min-w-3 flex-1 bg-[#d7dde6] sm:block"
                  />
                ) : (
                  <span aria-hidden className="mr-2 hidden min-w-3 flex-1 sm:block" />
                )}

                <span
                  className={`relative z-[1] grid size-6 shrink-0 place-items-center rounded-full ${
                    stopped
                      ? "bg-[#dc2626] text-white"
                      : completed
                        ? "bg-[#16a34a] text-white"
                        : "bg-[#10284d] text-[#f2b735] ring-2 ring-[#f2b735]/35"
                  }`}
                >
                  {stopped ? (
                    <X className="size-3" strokeWidth={3} aria-hidden />
                  ) : completed ? (
                    <Check className="size-3" strokeWidth={3} aria-hidden />
                  ) : (
                    <Circle className="size-2 fill-current" strokeWidth={0} aria-hidden />
                  )}
                </span>

                {!current ? (
                  <span
                    aria-hidden
                    className="ml-2 hidden h-px min-w-3 flex-1 bg-[#d7dde6] sm:block"
                  />
                ) : (
                  <span aria-hidden className="ml-2 hidden min-w-3 flex-1 sm:block" />
                )}
              </div>

              <div className="min-w-0 pl-2.5 sm:mt-1.5 sm:pl-0 sm:px-1">
                <p
                  className={`truncate text-[12px] leading-tight ${
                    current ? "font-bold text-[#10284d]" : "font-semibold text-[#243447]"
                  }`}
                >
                  {label}
                </p>
                {step.date ? (
                  <p className="mt-0.5 break-words text-[10px] leading-tight text-[#8a92a3]">
                    {when(step.date)}
                    {step.user ? ` · ${step.user}` : ""}
                  </p>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
