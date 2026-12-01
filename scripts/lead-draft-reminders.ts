import { runLeadDraftReminderJob } from "@/modules/leads/draft-reminder-job";

async function main() {
  const result = await runLeadDraftReminderJob();
  console.log(JSON.stringify(result, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
