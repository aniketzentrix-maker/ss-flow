"use client";

import { TableRowActions } from "@/components/desk/table-row-actions";
import { usePost } from "@/components/use-post";

export function SalesOrderRowActions({ id, number, canDelete }: {
  id: string;
  number: string;
  canDelete: boolean;
}) {
  const { post, pending } = usePost();
  return (
    <TableRowActions actions={[
      { label: "View sales order", icon: "view", href: `/sales/${id}` },
      ...(canDelete ? [{
        label: "Delete sales order",
        icon: "delete" as const,
        tone: "danger" as const,
        disabled: pending,
        confirm: {
          title: "Delete sales order?",
          message: `Delete ${number}? This order will be removed from the sales order list.`,
          confirmText: "Delete",
          cancelText: "Cancel",
          tone: "danger" as const,
        },
        onClick: () => post(`/api/v1/sales/orders/${id}/delete`, {}, { successMessage: "Sales order deleted." }),
      }] : []),
    ]} />
  );
}
