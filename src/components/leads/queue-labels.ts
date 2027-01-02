import type { QueueKind } from "@/modules/leads/work-queue";

export const queueLabels: Record<QueueKind, string> = {
  call: "Calls today",
  meeting: "Meetings today",
  task: "Overdue tasks",
  "follow-up": "Lead follow-ups",
  unassigned: "Unassigned leads",
};
