import { z } from "zod";
import { LEAD_PRIORITIES, LEAD_SOURCES, LEAD_STATUSES } from "./status";

export const leadColumns = {
  phone: "Phone", priority: "Priority", source: "Source", assignee: "Assigned",
  followup: "Next follow-up", requiredDate: "Required date", promisedDate: "Promised date",
};

const flag = z.literal("1");
const filters = z.object({
  q: z.string().trim().max(250),
  status: z.enum(LEAD_STATUSES),
  priority: z.enum(LEAD_PRIORITIES),
  source: z.enum(LEAD_SOURCES),
  assigneeId: z.string().uuid(),
  owner: z.enum(["me", "none"]),
  saved: flag, today: flag, overdue: flag, unconfirmed: flag, stale: flag, due: flag, open: flag,
  sort: z.enum(["createdAt", "oldest", "customerName", "nextFollowUpAt", "leadNumber", "requiredDeliveryDate", "promisedDeliveryDate"]),
  layout: z.enum(["board", "table"]),
  size: z.enum(["10", "20", "25", "50"]),
  hide: z.string().transform(value => Object.keys(leadColumns).filter(key => value.split(",").includes(key)).join(",")),
}).partial();

export function leadViewQuery(raw: string) {
  const parsed = filters.safeParse(Object.fromEntries(new URLSearchParams(raw)));
  if (!parsed.success) return null;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(parsed.data)) {
    if (value) params.set(key, value);
  }
  return params.toString();
}

export const viewChange = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("save"),
    name: z.string().trim().min(1).max(60),
    query: z.string().max(4096).transform(leadViewQuery).pipe(z.string()),
  }),
  z.object({ action: z.literal("remove"), id: z.string().uuid() }),
]);

export type SavedView = { id: string; name: string; query: string };
