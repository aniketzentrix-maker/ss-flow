import { HelpCenter } from "@/components/help/help-center";
import { requirePage } from "@/lib/access";
import { helpGuidesForSession } from "@/modules/help/catalog";

export default async function DeskHelpPage() {
  const session = await requirePage();
  return <HelpCenter guides={helpGuidesForSession(session, "desk")} />;
}
