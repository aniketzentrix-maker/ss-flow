import Link from "next/link";
import {
  Clock,
  Cog,
  ClipboardList,
  Layers,
  LineChart,
  Lock,
  Package,
  PackageCheck,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Wrench,
} from "lucide-react";
import { KpiCard } from "@/components/kpi-card";
import { requirePage } from "@/lib/access";
import { kg } from "@/lib/format";
import { dashboardData, listShifts } from "@/lib/queries";

function kgParts(formatted: string) {
  const trimmed = formatted.replace(/\s*kg\s*$/i, "").trim();
  return { value: trimmed, unit: "kg" };
}

const kpiGrid = "grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(160px,1fr))]";

export default async function DashboardPage() {
  const session = await requirePage("dashboard.view");
  const [data, shifts] = await Promise.all([
    dashboardData(session.plantIds),
    listShifts(session.plantIds),
  ]);
  const running = Number(data.machines.running ?? 0);
  const down = Number(data.machines.down ?? 0);
  const idle = Number(data.machines.idle ?? 0);
  const machineTotal = running + down + idle;
  const dateLabel = new Intl.DateTimeFormat("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date());
  const shiftLabel = shifts.map((shift) => `${shift.name} ${shift.startTime}–${shift.endTime}`).join(" · ") || "No shift configured";
  const actions = [
    session.permissions.has("job.approve") && data.pendingApprovals > 0
      ? { href: "/job-approvals", label: `Step approvals (${data.pendingApprovals})`, primary: true }
      : null,
    session.permissions.has("job.assign") ? { href: "/jobs", label: "Job board", primary: !session.permissions.has("job.approve") || data.pendingApprovals === 0 } : null,
    session.permissions.has("job.approve") && data.pendingApprovals === 0
      ? { href: "/job-approvals", label: "Step approvals", primary: false }
      : null,
    session.permissions.has("production.manage") ? { href: "/production", label: "Production", primary: false } : null,
    session.permissions.has("purchase.manage") ? { href: "/purchase-orders", label: "Purchase orders", primary: false } : null,
    session.permissions.has("inventory.view") ? { href: "/inventory", label: "Stock", primary: false } : null,
  ].filter((item) => item !== null);

  const output = kgParts(kg(data.output));
  const available = kgParts(kg(data.available));

  const overview = [
    {
      label: "Production today",
      ...output,
      icon: LineChart,
      // Solid green icon, very-light green card tint
      iconClassName: "bg-[#22c55e] text-white",
      cardClassName: "border-[#bbf7d0] bg-[#f0fdf4]",
    },
    {
      label: "Active jobs",
      value: String(data.activeJobs),
      unit: undefined,
      icon: ClipboardList,
      // Solid blue icon, very-light blue card tint
      iconClassName: "bg-[#3b82f6] text-white",
      cardClassName: "border-[#bfdbfe] bg-[#eff6ff]",
    },
    ...(session.permissions.has("job.approve")
      ? [
          {
            label: "Steps awaiting approval",
            value: String(data.pendingApprovals),
            unit: undefined,
            icon: ClipboardList,
            // Solid orange icon, very-light amber card tint
            iconClassName: "bg-[#f97316] text-white",
            cardClassName: "border-[#fed7aa] bg-[#fff7ed]",
          },
        ]
      : []),
    {
      label: "Raw material stock",
      ...available,
      icon: Package,
      // Solid violet icon, very-light purple card tint
      iconClassName: "bg-[#8b5cf6] text-white",
      cardClassName: "border-[#ddd6fe] bg-[#f5f3ff]",
    },
    {
      label: "Machines online",
      value: `${running} / ${machineTotal}`,
      unit: undefined,
      icon: Cog,
      // Solid cyan icon, very-light cyan card tint
      iconClassName: "bg-[#06b6d4] text-white",
      cardClassName: "border-[#a5f3fc] bg-[#ecfeff]",
    },
  ] as const;

  const materialQuality = [
    {
      label: "QC hold",
      ...kgParts(kg(data.hold)),
      icon: ShieldCheck,
      iconClassName: "bg-[#f97316] text-white",
      cardClassName: "border-[#fed7aa] bg-[#fff7ed]",
    },
    {
      label: "WIP",
      ...kgParts(kg(data.wip)),
      icon: Layers,
      iconClassName: "bg-[#6366f1] text-white",
      cardClassName: "border-[#c7d2fe] bg-[#eef2ff]",
    },
    {
      label: "Finished",
      ...kgParts(kg(data.finished)),
      icon: PackageCheck,
      iconClassName: "bg-[#22c55e] text-white",
      cardClassName: "border-[#bbf7d0] bg-[#f0fdf4]",
    },
    {
      label: "Reserved",
      ...kgParts(kg(data.reserved)),
      icon: Lock,
      iconClassName: "bg-[#64748b] text-white",
      cardClassName: "border-[#cbd5e1] bg-[#f8fafc]",
    },
    {
      label: "Scrap today",
      ...kgParts(kg(data.scrap)),
      icon: Trash2,
      iconClassName: "bg-[#ef4444] text-white",
      cardClassName: "border-[#fecaca] bg-[#fef2f2]",
    },
    {
      label: "Delayed jobs",
      value: String(data.delayedJobs),
      unit: undefined,
      icon: Clock,
      iconClassName: "bg-[#dc2626] text-white",
      cardClassName: "border-[#fecaca] bg-[#fef2f2]",
    },
    {
      label: "Pending QC",
      value: String(data.pendingQc),
      unit: undefined,
      icon: ShieldAlert,
      iconClassName: "bg-[#f59e0b] text-white",
      cardClassName: "border-[#fde68a] bg-[#fffbeb]",
    },
    {
      label: "Machines down",
      value: String(down),
      unit: undefined,
      icon: Wrench,
      iconClassName: "bg-[#e11d48] text-white",
      cardClassName: "border-[#fecdd3] bg-[#fff1f2]",
    },
  ] as const;

  return (
    <div className="mx-auto max-w-[1280px]">
      {/* ── Header ── */}
      <section className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#16a34a]">{dateLabel}</p>
          <h1 className="mt-1.5 text-[34px] font-bold tracking-[-0.02em] text-[var(--ink)]">Operations overview</h1>
          <p className="mt-1 text-[14px] text-[var(--ink-muted)]">
            Everything happening on your production floor.
          </p>
          <p className="mt-1.5 flex items-center gap-1.5 text-[13px] text-[var(--ink-muted)]">
            <Clock className="size-3.5 shrink-0" strokeWidth={1.75} />
            SS Metals · {shiftLabel}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {actions.map((action) => (
            <Link
              key={action.href}
              href={action.href}
              className={action.primary ? "btn-dashboard-primary" : "btn-dashboard-secondary"}
            >
              {action.label}
            </Link>
          ))}
        </div>
      </section>

      {/* ── Today at a glance ── */}
      <section className="mt-8">
        <h2 className="text-[13px] font-semibold text-[var(--ink)]">Today at a glance</h2>
        <div className={`mt-3 ${kpiGrid}`}>
          {overview.map((row) => (
            <KpiCard
              key={row.label}
              label={row.label}
              value={row.value}
              unit={"unit" in row ? row.unit : undefined}
              icon={row.icon}
              iconClassName={row.iconClassName}
              cardClassName={row.cardClassName}
            />
          ))}
        </div>
      </section>

      {/* ── Material & quality ── */}
      <section className="mt-8">
        <h2 className="text-[13px] font-semibold text-[var(--ink)]">Material &amp; quality</h2>
        <div className={`mt-3 ${kpiGrid}`}>
          {materialQuality.map((row) => (
            <KpiCard
              key={row.label}
              label={row.label}
              value={row.value}
              unit={"unit" in row ? row.unit : undefined}
              icon={row.icon}
              iconClassName={row.iconClassName}
              cardClassName={row.cardClassName}
            />
          ))}
        </div>
      </section>
    </div>
  );
}
