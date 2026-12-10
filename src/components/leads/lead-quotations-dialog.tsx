"use client";

import { useSearchParams } from "next/navigation";
import { CreateDialog } from "@/components/create-dialog";

/**
 * Quotations live in a dialog on lead detail. Deep links from notifications
 * (`?quotation=…` or `?open=quotations`) open this dialog automatically.
 */
export function LeadQuotationsDialog({ children }: { children: React.ReactNode }) {
  const searchParams = useSearchParams();
  const openFromLink =
    searchParams.get("open") === "quotations" ||
    Boolean(searchParams.get("quotation")?.trim());

  return (
    <CreateDialog
      wide
      closeOnSave={false}
      defaultOpen={openFromLink}
      label="Quotations"
      title="Quotations"
    >
      {children}
    </CreateDialog>
  );
}
