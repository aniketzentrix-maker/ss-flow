import { ListingPagination } from "@/components/listing-pagination";

export function LeadPagination(props: {
  page: number; pageSize: number; total: number; filters: Record<string, string | undefined>;
}) {
  return <ListingPagination {...props} path="/leads" noun="leads" />;
}
