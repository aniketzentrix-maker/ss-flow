export function DeskFormPage({
  title,
  detail,
  children,
  boxed = true,
  wide = false,
  compact = false,
}: {
  title: string;
  detail?: string;
  /** @deprecated Shell page nav provides back + breadcrumbs. Kept optional for call-site compatibility. */
  backHref?: string;
  /** @deprecated Shell page nav provides back + breadcrumbs. Kept optional for call-site compatibility. */
  backLabel?: string;
  children: React.ReactNode;
  boxed?: boolean;
  wide?: boolean;
  compact?: boolean;
}) {
  return (
    <div
      className={`mx-auto w-full px-1 ${compact ? "space-y-3" : "space-y-6"} ${
        wide ? "max-w-[min(100%,1680px)]" : "max-w-[min(100%,1600px)]"
      }`}
    >
      <div>
        <h1 className="text-[22px] leading-tight font-semibold tracking-tight text-[var(--ink)]">{title}</h1>
        {detail ? <p className="mt-1 text-sm text-[var(--ink-muted)]">{detail}</p> : null}
      </div>
      {boxed ? (
        <div className="w-full rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm sm:p-6">{children}</div>
      ) : (
        children
      )}
    </div>
  );
}
