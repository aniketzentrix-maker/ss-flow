import { CallCreateForm } from "@/components/calls/call-create-form";
import { DeskFormPage } from "@/components/desk";
import { requirePage } from "@/lib/access";
import { listDeskUsers } from "@/lib/queries";

export default async function NewCallPage() {
  const session = await requirePage("dashboard.view");
  const users = await listDeskUsers(session.plantIds);
  const owners = users.map((user) => ({ id: user.id, name: user.name, email: user.email }));
  return <DeskFormPage title="Create call" detail="Log an inbound call or schedule an outbound follow-up."><CallCreateForm owners={owners} currentUserId={owners.some((owner) => owner.id === session.userId) ? session.userId : (owners[0]?.id ?? session.userId)} /></DeskFormPage>;
}
