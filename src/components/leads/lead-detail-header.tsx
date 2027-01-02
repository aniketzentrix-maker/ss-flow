import Link from "next/link";
import {
  CalendarDays,
  FileText,
  Globe,
  Mail,
  Phone,
  ShoppingBag,
  Tag,
  UserRound,
} from "lucide-react";
import { DetailActionLink } from "@/components/detail";
import { when } from "@/lib/format";
import { leadPriorityLabel, leadSourceLabel, leadStatusLabel } from "@/modules/leads/status";

function sourceIcon(source: string) {
  const key = source.toUpperCase();
  const props = { className: "size-3.5", strokeWidth: 1.75, "aria-hidden": true };
  if (key.includes("PHONE") || key.includes("CALL")) return <Phone {...props} />;
  if (key.includes("EMAIL") || key.includes("MAIL")) return <Mail {...props} />;
  if (key.includes("WEB") || key.includes("SITE") || key.includes("FORM")) return <Globe {...props} />;
  return <UserRound {...props} />;
}

export function LeadDetailHeader({
  leadNumber, customerName, company, owner, phone, email, bookmark,
  status,
  source,
  priority,
  createdAt,
  salesOrder,
  canResumeDraft,
  resumeHref,
}: {
  leadNumber: string;
  customerName: string;
  company: string;
  owner: string;
  phone: string;
  email: string | null;
  bookmark: React.ReactNode;
  status: string;
  source: string;
  priority: string;
  createdAt: Date | string;
  salesOrder?: { id: string; number?: string | null } | null;
  canResumeDraft?: boolean;
  resumeHref?: string;
}) {
  const statusLabel = leadStatusLabel(status);
  const sourceLabel = leadSourceLabel(source);
  const priorityLabel = leadPriorityLabel(priority);

  return (
    <section className="overflow-hidden rounded-[16px] border border-[#e5e8ee] bg-white shadow-sm">
      <div className="flex flex-col lg:flex-row">
        <div className="flex min-w-0 flex-1 items-start gap-3.5 px-4 py-4 sm:px-5 sm:py-5">
          <div className="grid size-11 shrink-0 place-items-center rounded-[12px] bg-[#e8eef7] text-[#10284d]">
            <FileText className="size-5" strokeWidth={1.75} aria-hidden />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[22px] font-bold leading-tight tracking-tight text-[#10284d] sm:text-[24px]">
                {customerName}
              </h1>
              {bookmark}
              <span className="text-sm font-medium text-muted">{leadNumber}</span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#10284d] px-2.5 py-1 text-[11px] font-semibold text-white">
                <span className="size-1.5 rounded-full bg-[#f2b735]" aria-hidden />
                {statusLabel}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#eef1f5] px-2.5 py-1 text-[11px] font-semibold text-[#4b5c70]">
                {sourceIcon(source)}
                {sourceLabel}
              </span>
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              {company !== customerName && <strong>{company}</strong>}
              <span className="inline-flex items-center gap-1.5"><UserRound size={14} />{owner}</span>
              {phone && phone !== "pending" && <a className="inline-flex items-center gap-1.5 text-accent hover:underline" href={"tel:" + phone}><Phone size={14} />{phone}</a>}
              {email && <a className="inline-flex items-center gap-1.5 break-all text-accent hover:underline" href={"mailto:" + email}><Mail size={14} />{email}</a>}
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[#6b7a8d]">
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
                Created {when(createdAt)}
              </span>
              <span className="hidden text-[#c5ccd6] sm:inline" aria-hidden>
                |
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Tag className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
                {priorityLabel} Priority
              </span>
            </div>

            {canResumeDraft && resumeHref ? (
              <div className="mt-3">
                <DetailActionLink href={resumeHref}>Resume lead</DetailActionLink>
              </div>
            ) : null}
          </div>
        </div>

        <div className="hidden w-px self-stretch bg-[#e5e8ee] lg:block" aria-hidden />

        <div className="flex shrink-0 items-center gap-3 border-t border-[#e5e8ee] px-4 py-4 sm:px-5 lg:min-w-[220px] lg:border-t-0 lg:pl-5">
          <div className="grid size-10 shrink-0 place-items-center rounded-[10px] bg-[#eef1f5] text-[#10284d]">
            <ShoppingBag className="size-5" strokeWidth={1.75} aria-hidden />
          </div>
          <div className="min-w-0">
            <p className="text-[14px] font-bold text-[#10284d]">Sales Order</p>
            {salesOrder ? (
              <Link
                href={`/sales/${salesOrder.id}`}
                className="mt-0.5 block truncate text-[12px] font-medium text-[#2563eb] hover:underline"
              >
                {salesOrder.number?.trim() || "View sales order"}
              </Link>
            ) : (
              <p className="mt-0.5 text-[12px] text-[#8a92a3]">No linked sales order yet</p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
