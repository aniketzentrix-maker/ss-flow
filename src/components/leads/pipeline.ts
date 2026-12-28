import { manualLeadStatusOptions } from "@/modules/leads/status";
import type { LeadListFilters } from "@/modules/leads/queries";

const sortable: NonNullable<LeadListFilters["sort"]>[] = [
  "createdAt", "leadNumber", "nextFollowUpAt", "requiredDeliveryDate", "promisedDeliveryDate",
];

function day(value?: string, end = false) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
  const date = new Date(value + "T00:00:00+05:30");
  if (Number.isFinite(date.getTime())) return new Date(date.getTime() + (end ? 86400000 : 0));
}

export function leadPageOptions(query: Record<string, string | undefined>): Partial<LeadListFilters> {
  const size = Number(query.pageSize);
  const gte = day(query.from);
  const lt = day(query.to, true);
  return {
    pageSize: [10, 20, 50].includes(size) ? size : 20,
    sort: sortable.find(key => key === query.sort),
    dir: query.dir === "asc" || query.dir === "desc" ? query.dir : undefined,
    assignedEmployeeId: query.assigned,
    createdRange: gte || lt ? { gte, lt } : undefined,
  };
}

// Match the two manual actions on lead detail. Scheduling a follow-up saves CONTACTED.
export function pipelineTargets(row: { status: string; orderType: string | null; salesOrderId: string | null }, manage: boolean) {
  if (!manage || row.salesOrderId) return [];
  return manualLeadStatusOptions(row.status, row.orderType)
    .filter(stage => stage === "CONTACTED" || stage === "LOST");
}

export async function saveStage(id: string, status: string, fields: FormData) {
  const response = await fetch("/api/v1/leads/" + id + "/status", {
    method: "POST",
    headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
    body: JSON.stringify({ ...Object.fromEntries(fields), status }),
  });
  const result = await response.json();
  if (!response.ok || result.data?.id !== id || result.data?.status !== status) {
    return { ok: false as const, message: result.error?.message || "Could not confirm the move. Refresh and try again." };
  }
  return { ok: true as const };
}
