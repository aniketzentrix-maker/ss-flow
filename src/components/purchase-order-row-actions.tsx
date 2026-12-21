"use client";

import { TableRowActions } from "@/components/desk/table-row-actions";
import { usePost } from "@/components/use-post";

export function PurchaseOrderRowActions({ id, number, canDelete }: {
  id: string;
  number: string;
  canDelete: boolean;
}) {
  const { post, pending } = usePost();
  return (
    <TableRowActions actions={[
      { label: "View purchase order", icon: "view", href: `/purchase-orders/${id}` },
      ...(canDelete ? [{
        label: "Delete purchase order",
        icon: "delete" as const,
        tone: "danger" as const,
        disabled: pending,
        confirm: {
          title: "Delete purchase order?",
          message: `Delete ${number}? You will no longer be able to edit this order or receive goods against it.`,
          confirmText: "Delete",
          cancelText: "Cancel",
          tone: "danger" as const,
        },
        onClick: () => post(`/api/v1/purchasing/orders/${id}/delete`, {}, { successMessage: "Purchase order deleted." }),
      }] : []),
    ]} />
  );
}
