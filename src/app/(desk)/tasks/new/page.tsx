import { TaskCreateForm } from "@/components/tasks/task-create-form";
import { DeskFormPage } from "@/components/desk";
import { requirePage } from "@/lib/access";
import { listDeskUsers } from "@/lib/queries";

export default async function NewTaskPage() {
  const session = await requirePage("dashboard.view");
  const users = await listDeskUsers(session.plantIds);
  const owners = users.map((user) => ({ id: user.id, name: user.name, email: user.email }));
  return <DeskFormPage title="Create task" detail="Add a clear owner, deadline and priority for the next piece of work."><TaskCreateForm owners={owners} currentUserId={owners.some((owner) => owner.id === session.userId) ? session.userId : (owners[0]?.id ?? session.userId)} /></DeskFormPage>;
}
