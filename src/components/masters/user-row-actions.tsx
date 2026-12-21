"use client";

import { TableRowActions } from "@/components/desk/table-row-actions";
import { usePost } from "@/components/use-post";

export function UserRowActions({ id, name, self, contactRole }: {
  id: string; name: string; self: boolean; contactRole?: "supplier" | "customer";
}) {
  const { post, pending } = usePost();
  const query = contactRole ? "?contact=" + contactRole : "";
  const kind = contactRole ?? "user";
  return (
    <TableRowActions
      actions={[
        { label: "View", href: `/users/${id}` + query, icon: "view" },
        { label: "Edit", href: `/users/${id}/edit` + query, icon: "edit" },
        {
          label: "Delete",
          icon: "delete",
          tone: "danger",
          disabled: self || pending,
          confirm: {
            title: "Delete " + kind + "?",
            message: "Remove " + name + " from the directory?",
            consequence: contactRole
              ? "Existing orders and leads will be preserved."
              : "This will disable the login. Historical records will be preserved.",
            confirmText: "Delete",
            cancelText: "Cancel",
            tone: "danger",
          },
          onClick: () => contactRole
            ? post("/api/v1/users/contact/delete", { id, role: contactRole }, "/users")
            : post(`/api/v1/users/${id}/delete`, {}, "/users"),
        },
      ]}
    />
  );
}
