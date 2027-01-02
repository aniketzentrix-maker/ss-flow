import { Plus } from "lucide-react";
import { DataTable, DeskListShell, DeskPrimaryCta } from "@/components/desk";
import { requirePage } from "@/lib/access";
import { listMeetings } from "@/modules/meetings/queries";

export default async function MeetingsPage() {
  const session = await requirePage("dashboard.view");
  const meetings = await listMeetings(session.plantIds);
  return <DeskListShell title="Meetings" detail="Schedule customer reviews, internal discussions and follow-ups." action={<DeskPrimaryCta href="/meetings/new" icon={Plus}>Create meeting</DeskPrimaryCta>}>
    <DataTable columns={[{ id: "title", header: "Title", cell: (row) => row.title }, { id: "from", header: "From", cell: (row) => row.startsAt.toLocaleString("en-IN") }, { id: "to", header: "To", cell: (row) => row.endsAt.toLocaleString("en-IN") }, { id: "venue", header: "Venue", cell: (row) => row.venue.replaceAll("_", " ") }, { id: "host", header: "Host", cell: (row) => row.host.name }, { id: "related", header: "Related to", cell: (row) => row.relatedTo || "—" }]} rows={meetings} getRowKey={(row) => row.id} emptyTitle="No meetings yet" emptyDetail="Create your first meeting to start planning your calendar." emptyAction={<DeskPrimaryCta href="/meetings/new" icon={Plus}>Create meeting</DeskPrimaryCta>} />
  </DeskListShell>;
}
