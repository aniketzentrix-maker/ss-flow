import { PageHeader, SimpleTable } from "@/components/ui";
import { requirePage } from "@/lib/access";
import { when } from "@/lib/format";
import { listNotifications } from "@/lib/queries";
import { MarkNotificationsRead } from "@/components/notification-actions";

/** Older lead links should open the Quotations dialog. */
function resolveNotificationHref(href: string | null) {
  if (!href) return undefined;
  try {
    const url = new URL(href, "http://ss-flow.local");
    if (url.origin !== "http://ss-flow.local" || !url.pathname.startsWith("/")) return undefined;
    if (/^\/leads\/[^/]+\/?$/.test(url.pathname)) {
      if (!url.searchParams.has("quotation") && url.searchParams.get("open") !== "quotations") {
        url.searchParams.set("open", "quotations");
      }
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return undefined;
  }
}

export default async function NotificationsPage() {
  const session = await requirePage();
  const rows = await listNotifications(session.userId);
  return (
    <div>
      <PageHeader
        title="Notifications"
        detail={`${rows.filter((row) => !row.readAt).length} unread`}
        action={
          <MarkNotificationsRead disabled={!rows.some((row) => !row.readAt)} />
        }
      />
      <SimpleTable
        columns={["", "When", "Title", "Detail"]}
        rowKeys={rows.map((row) => row.id)}
        rowHrefs={rows.map((row) => resolveNotificationHref(row.href))}
        rows={rows.map((row) => [
          row.readAt ? (
            ""
          ) : (
            <span
              key={row.id}
              className="inline-block size-2 rounded-full bg-danger"
              aria-label="Unread"
            />
          ),
          when(row.createdAt),
          row.title,
          row.body,
        ])}
      />
    </div>
  );
}
