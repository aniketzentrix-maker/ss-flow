import { NextResponse } from "next/server";
import { runLeadDraftReminderJob } from "@/modules/leads/draft-reminder-job";

/** Draft lead 2h reminders + senior escalation (cron or manual). */
export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (secret) {
    const auth = request.headers.get("authorization");
    if (auth !== `Bearer ${secret}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const result = await runLeadDraftReminderJob();
  return NextResponse.json({ data: result });
}
