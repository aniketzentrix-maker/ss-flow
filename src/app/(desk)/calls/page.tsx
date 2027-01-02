import { Plus } from "lucide-react";
import { DataTable, DeskListShell, DeskPrimaryCta } from "@/components/desk";
import { StatusBadge } from "@/components/status-badge";
import { requirePage } from "@/lib/access";
import { listCalls } from "@/modules/calls/queries";

export default async function CallsPage() {
  const session = await requirePage("dashboard.view");
  const calls = await listCalls(session.plantIds);
  return <DeskListShell title="Calls" detail="Schedule calls, record outcomes and keep follow-ups visible." action={<DeskPrimaryCta href="/calls/new" icon={Plus}>Create call</DeskPrimaryCta>}>
    <DataTable columns={[{ id: "subject", header: "Subject", cell: (row) => row.subject }, { id: "type", header: "Call type", cell: (row) => row.callType }, { id: "startsAt", header: "Call start time", cell: (row) => row.startsAt.toLocaleString("en-IN") }, { id: "duration", header: "Duration", cell: (row) => `${row.durationMins}:${String(row.durationSecs).padStart(2, "0")}` }, { id: "status", header: "Status", cell: (row) => <StatusBadge label={row.status} tone={row.status === "completed" ? "success" : "info"} /> }, { id: "owner", header: "Call owner", cell: (row) => row.owner.name }, { id: "related", header: "Related to", cell: (row) => row.relatedTo || "—" }]} rows={calls} getRowKey={(row) => row.id} emptyTitle="No calls yet" emptyDetail="Schedule your first call to start tracking follow-ups." emptyAction={<DeskPrimaryCta href="/calls/new" icon={Plus}>Create call</DeskPrimaryCta>} />
  </DeskListShell>;
}
