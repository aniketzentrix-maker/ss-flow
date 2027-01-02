import Link from "next/link";
import { requirePage } from "@/lib/access";
import { DeskListShell } from "@/components/desk";
import { queueLabels } from "@/components/leads/queue-labels";
import { canViewTeamQueue, loadLeadQueue, type QueueKind } from "@/modules/leads/work-queue";

export default async function WorkQueuePage({ searchParams }: {
  searchParams: Promise<{ view?: string; kind?: string; page?: string }>;
}) {
  const session = await requirePage("lead.view");
  const params = await searchParams;
  const canViewTeam = canViewTeamQueue(session);
  const team = canViewTeam && params.view === "team";
  const kinds = (Object.keys(queueLabels) as QueueKind[]).filter(kind => team || kind !== "unassigned");
  const active = kinds.find(kind => kind === params.kind);
  const page = active ? Math.min(10000, Math.max(1, Math.floor(Number(params.page)) || 1)) : 1;
  const limit = 25;
  const data = await loadLeadQueue(session, team, limit, new Date(), page, active);
  const sections = active ? [active] : kinds;
  const href = (kind?: QueueKind, nextPage = 1) => {
    const query = new URLSearchParams();
    if (team) query.set("view", "team");
    if (kind) query.set("kind", kind);
    if (nextPage > 1) query.set("page", String(nextPage));
    return "/leads/work-queue" + (query.size ? "?" + query.toString() : "");
  };
  const tabs = [{ label: "My Follow-ups", href: "/leads/work-queue", current: !team }];
  if (canViewTeam) tabs.push({ label: "Team Queue", href: "/leads/work-queue?view=team", current: team });

  return (
    <DeskListShell title={team ? "Team Queue" : "My Follow-ups"} compact
      action={session.permissions.has("lead.manage") ? <Link href="/leads/new" className="btn-primary">Create lead</Link> : undefined}>
      <nav aria-label="Queue scope" className="flex flex-wrap gap-4 border-b border-border">
        {tabs.map(tab => <Link key={tab.href} href={tab.href} aria-current={tab.current ? "page" : undefined}
          className={`border-b-2 px-1 py-2 text-sm font-medium ${tab.current ? "border-accent text-accent" : "border-transparent text-muted"}`}>
          {tab.label}
        </Link>)}
      </nav>
      <nav aria-label="Activity types" className="flex flex-wrap items-center gap-2">
        <Link href={href()} aria-current={!active ? "page" : undefined} className="rounded-lg border border-border bg-card px-3 py-2 text-sm aria-[current=page]:border-accent">All</Link>
        {kinds.map(kind => (
          <Link key={kind} href={href(kind)} aria-current={active === kind ? "page" : undefined}
            className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm aria-[current=page]:border-accent">
            {queueLabels[kind]} <span className="rounded bg-muted/20 px-1.5 text-xs tabular-nums">{data.counts[kind]}</span>
          </Link>
        ))}
      </nav>
      <div className="grid items-start gap-3 xl:grid-cols-2">
        {sections.map(kind => {
          const items = data.items.filter(row => row.kind === kind);
          return (
            <section key={kind} className={`overflow-hidden rounded-xl border border-border bg-card ${active ? "xl:col-span-2" : ""}`}>
              <h2 className="border-b border-border px-4 py-3 text-sm font-semibold">{queueLabels[kind]}</h2>
              {!items.length ? <p className="px-4 py-3 text-sm text-muted">No records</p> : (
                <ul className="divide-y divide-border">
                  {items.map(row => (
                    <li key={row.id}>
                      <Link href={row.href} prefetch={false} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm hover:bg-muted/15">
                        <span className="min-w-0">
                          <span className="block break-words font-medium text-accent">{row.title}</span>
                          <span className="text-xs text-muted">{[row.lead, team ? row.owner : null].filter(Boolean).join(" · ")}</span>
                        </span>
                        <span className={row.overdue ? "text-xs text-danger" : "text-xs text-muted"}>{row.time}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {(data.counts[kind] > limit || page > 1) && (
                <nav aria-label={queueLabels[kind] + " pages"} className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2 text-xs">
                  <span className="text-muted">{data.counts[kind]} total</span>
                  <div className="flex gap-3 font-medium text-accent">
                    {page > 1 && <Link href={href(kind, page - 1)}>Previous</Link>}
                    {!active ? <Link href={href(kind)}>View all</Link>
                      : page * limit < data.counts[kind] && <Link href={href(kind, page + 1)}>Next</Link>}
                  </div>
                </nav>
              )}
            </section>
          );
        })}
      </div>
    </DeskListShell>
  );
}
