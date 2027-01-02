import { PageHeader } from "@/components/ui";

export function DeskListShell({
  title,
  detail,
  action,
  compact = false,
  children,
}: {
  title: string;
  detail?: string;
  action?: React.ReactNode;
  compact?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={compact
        ? "mx-auto w-full max-w-[1680px] space-y-3 [&>div:first-child]:mb-0 [&>div:first-child]:flex-row [&>div:first-child]:flex-wrap [&>div:first-child]:items-center [&>div:first-child]:justify-between"
        : "mx-auto max-w-[1280px] space-y-8"}>
      <PageHeader title={title} detail={detail} action={action} />
      {children}
    </div>
  );
}
