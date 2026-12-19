"use client";

import { useSearchParams } from "next/navigation";
import { ListingPagination } from "@/components/listing-pagination";

export function InventoryPager({ action, ...props }: {
  action: string; page: number; pageSize: number; total: number;
}) {
  const params = useSearchParams();
  return <ListingPagination {...props} path={action} filters={Object.fromEntries(params)} sizes={[25, 50, 100]} />;
}
