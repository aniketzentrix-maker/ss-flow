import { MeetingCreateForm } from "@/components/meetings/meeting-create-form";
import { DeskFormPage } from "@/components/desk";
import { requirePage } from "@/lib/access";
import { listDeskUsers } from "@/lib/queries";

export default async function NewMeetingPage() {
  const session = await requirePage("dashboard.view");
  const users = await listDeskUsers(session.plantIds);
  const hosts = users.map((user) => ({ id: user.id, name: user.name, email: user.email }));
  return <DeskFormPage title="Create meeting" detail="Add the schedule, host and context for the meeting."><MeetingCreateForm hosts={hosts} currentUserId={hosts.some((host) => host.id === session.userId) ? session.userId : (hosts[0]?.id ?? session.userId)} /></DeskFormPage>;
}
