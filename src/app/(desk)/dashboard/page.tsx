import Link from "next/link";
import { Activity, AlertTriangle, ArrowRight, ClipboardCheck, Factory, Package, PlayCircle, Settings2, Truck } from "lucide-react";
import { KpiCard } from "@/components/kpi-card";
import { requirePage } from "@/lib/access";
import { APP_LOCALE, APP_TIME_ZONE, kg } from "@/lib/format";
import { dashboardData, listShifts } from "@/lib/queries";

function kgParts(formatted: string) {
  const trimmed = formatted.replace(/\s*kg\s*$/i, "").trim();
  return { value: trimmed, unit: "kg" };
}

export default async function DashboardPage() {
  const session = await requirePage("dashboard.view");
  const [data, shifts] = await Promise.all([dashboardData(session.plantIds), listShifts(session.plantIds)]);
  const running = Number(data.machines.running ?? 0);
  const down = Number(data.machines.down ?? 0);
  const idle = Number(data.machines.idle ?? 0);
  const machineTotal = running + down + idle;
  const dateLabel = new Intl.DateTimeFormat(APP_LOCALE, { weekday: "long", day: "numeric", month: "long", timeZone: APP_TIME_ZONE }).format(new Date());
  const shiftLabel = shifts.map((shift) => `${shift.name} ${shift.startTime}–${shift.endTime}`).join(" · ") || "No shift configured";
  const output = kgParts(kg(data.output));
  const available = kgParts(kg(data.available));
  const actions = [
    session.permissions.has("job.approve") ? { href: "/job-approvals", label: `Step approvals (${data.pendingApprovals})`, primary: data.pendingApprovals > 0 } : null,
    session.permissions.has("job.assign") ? { href: "/jobs", label: "Job board", primary: false } : null,
    session.permissions.has("production.manage") ? { href: "/production", label: "Production", primary: false } : null,
  ].filter((item): item is { href: string; label: string; primary: boolean } => item !== null);
  const overview = [
    { label: "Production today", ...output, icon: Activity, iconClassName: "bg-[#22c55e] text-white", cardClassName: "border-[#bbf7d0] bg-[#f0fdf4]" },
    { label: "Active jobs", value: String(data.activeJobs), unit: undefined, icon: PlayCircle, iconClassName: "bg-[#3b82f6] text-white", cardClassName: "border-[#bfdbfe] bg-[#eff6ff]" },
    ...(session.permissions.has("job.approve") ? [{ label: "Steps awaiting approval", value: String(data.pendingApprovals), unit: undefined, icon: ClipboardCheck, iconClassName: "bg-[#f97316] text-white", cardClassName: "border-[#fed7aa] bg-[#fff7ed]" }] : []),
    { label: "Raw material stock", ...available, icon: Package, iconClassName: "bg-[#8b5cf6] text-white", cardClassName: "border-[#ddd6fe] bg-[#f5f3ff]" },
    { label: "Machines online", value: `${running} / ${machineTotal}`, unit: undefined, icon: Factory, iconClassName: "bg-[#06b6d4] text-white", cardClassName: "border-[#a5f3fc] bg-[#ecfeff]" },
  ] as const;

  return (
    <div className="mx-auto max-w-[1440px]">
      <section className="overflow-hidden rounded-2xl border border-[#dbe4ee] bg-[linear-gradient(135deg,#eef5ff_0%,#ffffff_58%,#fff8ea_100%)] px-5 py-6 shadow-sm sm:px-8 sm:py-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#64748b]">SS Steel Flow · {dateLabel}</p>
            <h1 className="mt-2 text-3xl font-bold tracking-[-0.03em] text-[#10284d] sm:text-4xl">Good morning, {session.name.split(" ")[0]}</h1>
            <p className="mt-2 max-w-xl text-sm text-[#526174]">A clear view of today&apos;s production, stock and work waiting for your team.</p>
            <p className="mt-3 text-xs font-medium text-[#64748b]">{shiftLabel}</p>
          </div>
          <div className="flex flex-wrap gap-2">{actions.map((action) => <Link key={action.href} href={action.href} className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2.5 text-sm font-semibold transition ${action.primary ? "bg-[#10284d] text-white hover:bg-[#183760]" : "border border-[#cdd8e5] bg-white/80 text-[#10284d] hover:bg-white"}`}>{action.label}<ArrowRight className="size-4" /></Link>)}</div>
        </div>
      </section>

      <section className="mt-7">
        <div className="flex items-center justify-between"><div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--ink-muted)]">Overview</p><h2 className="mt-1 text-xl font-semibold text-[var(--ink)]">Today at a glance</h2></div><span className="hidden items-center gap-1.5 text-xs font-medium text-[var(--ink-muted)] sm:flex"><Activity className="size-3.5 text-[#16a34a]" /> Live operational data</span></div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">{overview.map((row) => <KpiCard key={row.label} label={row.label} value={row.value} unit={"unit" in row ? row.unit : undefined} icon={row.icon} iconClassName={row.iconClassName} cardClassName={row.cardClassName} />)}</div>
      </section>

      <section className="mt-7 grid gap-4 lg:grid-cols-[1.25fr_0.75fr]">
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-sm sm:p-6"><div className="flex items-start justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--ink-muted)]">Work centre</p><h2 className="mt-1 text-xl font-semibold text-[var(--ink)]">Production pulse</h2></div><Factory className="size-5 text-[#2563eb]" /></div><div className="mt-6 grid gap-3 sm:grid-cols-3"><div className="rounded-xl bg-[#f0fdf4] p-4"><p className="text-xs text-[#166534]">Machines online</p><p className="mt-2 text-2xl font-bold text-[#14532d]">{running}<span className="text-sm font-medium text-[#4d7c5b]"> / {machineTotal}</span></p></div><div className="rounded-xl bg-[#eff6ff] p-4"><p className="text-xs text-[#1d4ed8]">In progress</p><p className="mt-2 text-2xl font-bold text-[#1e3a8a]">{data.activeJobs}</p></div><div className="rounded-xl bg-[#fff7ed] p-4"><p className="text-xs text-[#9a3412]">Output today</p><p className="mt-2 text-2xl font-bold text-[#7c2d12]">{output.value}<span className="ml-1 text-sm font-medium">kg</span></p></div></div></div>
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-sm sm:p-6"><div className="flex items-start justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--ink-muted)]">Attention</p><h2 className="mt-1 text-xl font-semibold text-[var(--ink)]">Needs your review</h2></div><AlertTriangle className="size-5 text-[#f59e0b]" /></div><div className="mt-4 space-y-2"><Link href="/job-approvals" className="flex items-center justify-between rounded-xl border border-[var(--border)] px-3.5 py-3 hover:bg-[var(--bg)]"><span className="flex items-center gap-2 text-sm text-[var(--ink)]"><ClipboardCheck className="size-4 text-[#f97316]" /> Approvals waiting</span><span className="font-mono text-sm font-bold">{data.pendingApprovals}</span></Link><Link href="/jobs" className="flex items-center justify-between rounded-xl border border-[var(--border)] px-3.5 py-3 hover:bg-[var(--bg)]"><span className="flex items-center gap-2 text-sm text-[var(--ink)]"><Truck className="size-4 text-[#dc2626]" /> Delayed jobs</span><span className="font-mono text-sm font-bold">{data.delayedJobs}</span></Link><Link href="/quality" className="flex items-center justify-between rounded-xl border border-[var(--border)] px-3.5 py-3 hover:bg-[var(--bg)]"><span className="flex items-center gap-2 text-sm text-[var(--ink)]"><Settings2 className="size-4 text-[#2563eb]" /> Pending QC</span><span className="font-mono text-sm font-bold">{data.pendingQc}</span></Link></div></div>
      </section>
    </div>
  );
}
