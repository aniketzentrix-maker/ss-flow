import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { CompleteAssignedTask } from "@/components/tasks/complete-assigned-task";
import { requirePage, homeFor } from "@/lib/access";
import { formatDate } from "@/lib/format";
import { getAssignedLeadTask } from "@/modules/tasks/assigned-lead-task";

export default async function AssignedLeadTaskPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePage();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const task = await getAssignedLeadTask(session, id);
  if (!task) notFound();

  return (
    <main className="mx-auto max-w-xl space-y-4 p-5 sm:py-12">
      <Link href={homeFor(session)} className="text-sm font-medium text-accent">Back to workspace</Link>
      <section className="space-y-4 rounded-xl border border-border bg-card p-5">
        <header>
          <p className="text-sm text-muted">Assigned task · {task.lead?.leadNumber}</p>
          <h1 className="mt-1 break-words text-xl font-semibold">{task.subject}</h1>
        </header>
        <dl className="grid grid-cols-2 gap-3 border-y border-border py-3 text-sm">
          <div><dt className="text-muted">Assigned by</dt><dd>{task.createdBy.name}</dd></div>
          <div><dt className="text-muted">Due date</dt><dd>{formatDate(task.dueDate)}</dd></div>
        </dl>
        {task.status === "completed" ? <p role="status" className="text-sm font-medium">Completed</p> : <CompleteAssignedTask id={task.id} />}
      </section>
    </main>
  );
}
