"use client";

import { TableRowActions } from "@/components/desk/table-row-actions";

export function JobRowActions({ id }: { id: string }) {
  return <TableRowActions actions={[{ label: "View job", href: `/jobs/${id}`, icon: "view" }]} />;
}
