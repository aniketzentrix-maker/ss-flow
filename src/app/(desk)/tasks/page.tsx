import { Plus } from "lucide-react";
import { DataTable, DeskListShell, DeskPrimaryCta } from "@/components/desk";
import { StatusBadge } from "@/components/status-badge";
import { requirePage } from "@/lib/access";
import { listTasks } from "@/modules/tasks/queries";

const labels: Record<string, string> = { not_started: "Not started", in_progress: "In progress", completed: "Completed", deferred: "Deferred", waiting: "Waiting" };
const priorities: Record<string, string> = { low: "Low", normal: "Normal", high: "High", highest: "Highest" };

export default async function TasksPage() {
  const session = await requirePage("dashboard.view");
  const tasks = await listTasks(session.plantIds);
  return <DeskListShell title="Tasks" detail="Plan follow-ups, assign ownership and keep work moving." action={<DeskPrimaryCta href="/tasks/new" icon={Plus}>Create task</DeskPrimaryCta>}>
    <DataTable columns={[{ id: "subject", header: "Subject", cell: (row) => row.subject }, { id: "due", header: "Due date", cell: (row) => row.dueDate ? row.dueDate.toLocaleDateString("en-IN") : "—" }, { id: "priority", header: "Priority", cell: (row) => priorities[row.priority] ?? row.priority }, { id: "owner", header: "Task owner", cell: (row) => row.owner.name }, { id: "status", header: "Status", cell: (row) => <StatusBadge label={labels[row.status] ?? row.status} tone={row.status === "completed" ? "success" : row.status === "deferred" ? "danger" : "info"} /> }]} rows={tasks} getRowKey={(row) => row.id} getRowHref={(row) => row.leadId && row.ownerId === session.userId ? "/tasks/" + row.id : undefined} emptyTitle="No tasks yet" emptyDetail="Create your first task to start tracking follow-ups." emptyAction={<DeskPrimaryCta href="/tasks/new" icon={Plus}>Create task</DeskPrimaryCta>} />
  </DeskListShell>;
}
