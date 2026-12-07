export default function NewLeadLoading() {
  return (
    <div
      aria-label="Loading new lead form"
      aria-busy="true"
      className="mx-auto max-w-[1280px] animate-pulse space-y-5"
    >
      <div className="space-y-2">
        <div className="h-3 w-24 rounded bg-[var(--detail-border)]" />
        <div className="h-8 w-48 rounded bg-[var(--detail-border)]" />
        <div className="h-3 w-72 rounded bg-[var(--detail-border)]" />
      </div>
      <div className="h-40 rounded-[14px] border border-[var(--detail-border)] bg-[var(--surface)]" />
      <div className="h-64 rounded-[14px] border border-[var(--detail-border)] bg-[var(--surface)]" />
      <div className="h-52 rounded-[14px] border border-[var(--detail-border)] bg-[var(--surface)]" />
    </div>
  );
}
