"use client";

import { TableRowActions } from "@/components/desk/table-row-actions";

export function MachineRowActions({ id }: { id: string }) {
  return <TableRowActions actions={[{ label: "View", href: `/machines/${id}`, icon: "view" }]} />;
}
